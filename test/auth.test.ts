import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));

vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
  cookies: async () => ({ get: () => undefined, set: () => {}, getAll: () => [] }),
}));
vi.mock("@/lib/email", () => ({
  sendLoginCode: vi.fn(async () => {}),
  sendNewDeviceAlert: vi.fn(async () => {}),
  sendSiteInvite: vi.fn(async () => {}),
  sendPasswordResetEmail: vi.fn(async () => {}),
  sendVerificationEmail: vi.fn(async () => {}),
}));
// Testler internete çıkmaz; gerçek kontrol kendi testinde sahte yanıtla çalışır.
vi.mock("@/lib/compromised-password", () => ({ assertPasswordNotCompromised: vi.fn(async () => {}) }));
vi.mock("botid/server", () => ({ checkBotId: vi.fn(async () => ({ isBot: false })) }));

import { createHash, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { DELETE as deleteClient } from "@/app/api/oauth-clients/[id]/route";
import { DELETE as revokeConsent } from "@/app/api/permissions/[id]/route";
import { POST as manage } from "@/app/api/admin/manage/route";
import { POST as changePassword } from "@/app/api/security/change-password/route";
import { POST as closeSessions } from "@/app/api/security/sessions/route";
import { recordAudit } from "@/lib/audit";
import { auth, isAdminUser } from "@/lib/auth";
import { socialErrorMessage } from "@/lib/auth-errors";
import { BOT_PROTECTED_PATHS } from "@/lib/bot-paths";
import { checkBotId } from "botid/server";
import { assertPasswordNotCompromised } from "@/lib/compromised-password";
import { DEMO_ACCOUNT, parseList, query } from "@/lib/db";
import { registerLoginDevice } from "@/lib/device-security";
import { sendLoginCode, sendNewDeviceAlert } from "@/lib/email";
import { emailHtml, emailText } from "@/lib/email-template";
import { archivePassword, assertPasswordNotReused } from "@/lib/password-history";

const BASE = "http://localhost:3000/api/auth";
const PASSWORD = "GucluParola12345";

// Hız sınırı IP başına çalışır; hız sınırını sınamayan istekler birbirini etkilemesin.
let requests = 0;
const uniqueIp = () => `10.0.${Math.floor(++requests / 250)}.${(requests % 250) + 1}`;

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return auth.handler(
    new Request(`${BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": uniqueIp(), ...headers },
      body: JSON.stringify(body),
    }),
  );
}

let counter = 0;
async function newUser() {
  const email = `kullanici${++counter}@test.dev`;
  const response = await post("/sign-up/email", { email, password: PASSWORD, name: "Test" });
  expect(response.status).toBe(200);
  const { user } = (await response.json()) as { user: { id: string } };
  return { id: user.id, email };
}

async function sessionCookie(email: string, password = PASSWORD) {
  const response = await post("/sign-in/email", { email, password });
  expect(response.status).toBe(200);
  return response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
}

async function signIn(email: string, password = PASSWORD) {
  const cookie = await sessionCookie(email, password);
  requestHeaders.current = new Headers({ cookie, origin: "http://localhost:3000" });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function newClient(userId: string) {
  const clientId = randomUUID();
  await query(`insert into "oauthClient" ("id", "clientId", "userId", "redirectUris") values ($1, $2, $3, '[]')`, [randomUUID(), clientId, userId]);
  return clientId;
}

beforeEach(() => {
  requestHeaders.current = new Headers();
  vi.mocked(sendNewDeviceAlert).mockClear();
});

describe("kayıt ve giriş", () => {
  it.each([
    ["kısa", "Kisa1"],
    ["büyük harfsiz", "gucluparola12345"],
    ["küçük harfsiz", "GUCLUPAROLA12345"],
    ["rakamsız", "GucluParolaOlsun"],
  ])("%s parolayı reddeder", async (_name, password) => {
    const response = await post("/sign-up/email", { email: `zayif${++counter}@test.dev`, password, name: "Test" });
    expect(response.status).toBe(400);
  });

  it("doğru parolayla girer, yanlış parolayı reddeder", async () => {
    const { email } = await newUser();
    expect((await post("/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
    expect((await post("/sign-in/email", { email, password: "YanlisParola12345" })).status).toBe(401);
  });

  it("demo hesabıyla giriş çalışır", async () => {
    const response = await post("/sign-in/email", { email: DEMO_ACCOUNT.email, password: DEMO_ACCOUNT.password });
    expect(response.status).toBe(200);
  });

  it("art arda hatalı girişi hız sınırına takar", async () => {
    const { email } = await newUser();
    const headers = { "x-forwarded-for": "203.0.113.7" };
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 7; attempt++) {
      statuses.push((await post("/sign-in/email", { email, password: "YanlisParola12345" }, headers)).status);
    }
    expect(statuses).toContain(429);
  });
});

describe("hesap: GitHub ile giriş", () => {
  /** GitHub'ın üç ucunu taklit eder ve giriş akışını baştan sona yürütür. */
  async function githubSignIn(id: number, email: string, verified: boolean, callbackURL = "/dashboard") {
    const start = await post("/sign-in/social", { provider: "github", callbackURL, errorCallbackURL: "/login" });
    const { url } = (await start.json()) as { url: string };
    const cookie = start.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const replies: Record<string, unknown> = {
      "https://github.com/login/oauth/access_token": { access_token: "test", token_type: "bearer", scope: "read:user,user:email" },
      "https://api.github.com/user": { id, login: "test", name: "Test", email: null, avatar_url: "https://example.com/a.png" },
      "https://api.github.com/user/emails": [{ email, primary: true, verified }],
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const target = String(input instanceof Request ? input.url : input);
      if (!(target in replies)) throw new Error(`Beklenmeyen istek: ${target}`);
      return Response.json(replies[target]);
    });
    try {
      const state = new URL(url).searchParams.get("state");
      const response = await auth.handler(new Request(`${BASE}/callback/github?code=test&state=${state}`, { headers: { cookie, "x-forwarded-for": uniqueIp() } }));
      return { url, location: response.headers.get("location"), cookies: response.headers.getSetCookie() };
    } finally {
      fetchMock.mockRestore();
    }
  }

  const githubAccounts = (email: string) =>
    query(`select a."accountId" from "account" a join "user" u on u."id" = a."userId" where u."email" = $1 and a."providerId" = 'github'`, [email]);

  it("yeni kullanıcıya hesap açar", async () => {
    const { url, location } = await githubSignIn(1001, "yeni-github@test.dev", true);
    expect(new URL(url).searchParams.get("redirect_uri")).toBe(`${BASE}/callback/github`);
    expect(location).toBe("/dashboard");
    expect(await githubAccounts("yeni-github@test.dev")).toEqual([{ accountId: "1001" }]);
  });

  it("aynı doğrulanmış e-postayı var olan hesaba bağlar", async () => {
    const user = await newUser();
    await query(`update "user" set "emailVerified" = true where "id" = $1`, [user.id]);
    expect((await githubSignIn(1002, user.email, true)).location).toBe("/dashboard");
    expect(await githubAccounts(user.email)).toEqual([{ accountId: "1002" }]);
  });

  it("GitHub'da doğrulanmamış e-postayla var olan hesaba giremez", async () => {
    const user = await newUser();
    await query(`update "user" set "emailVerified" = true where "id" = $1`, [user.id]);
    expect((await githubSignIn(1003, user.email, false)).location).toContain("/login?error=account_not_linked");
    expect(await githubAccounts(user.email)).toEqual([]);
  });

  it("iki adımlı doğrulama açıksa GitHub ile girişte de sorar", async () => {
    const user = await newUser();
    await query(`update "user" set "emailVerified" = true, "twoFactorEnabled" = true where "id" = $1`, [user.id]);
    await query(`delete from "session" where "userId" = $1`, [user.id]);
    const { location, cookies } = await githubSignIn(1004, user.email, true, "http://localhost:3000/login?client_id=site&sig=x");
    expect(location).toBe("/two-factor?client_id=site&sig=x");
    expect(cookies.some((cookie) => cookie.startsWith("auth.two_factor="))).toBe(true);
    expect(cookies.filter((cookie) => cookie.startsWith("auth.session_token=")).at(-1)).toContain("Max-Age=0");
    expect(await query(`select 1 from "session" where "userId" = $1`, [user.id])).toHaveLength(0);
  });

  it("adresteki bilinmeyen hata kodunu ekrana yazmaz", () => {
    expect(socialErrorMessage(null)).toBeNull();
    expect(socialErrorMessage("access_denied")).toBe("Giriş izni verilmedi.");
    for (const code of ["parolani-su-siteye-yaz", "constructor"]) expect(socialErrorMessage(code)).toBe("İşlem tamamlanamadı. Tekrar dene.");
  });
});

describe("hesap: e-posta koduyla giriş", () => {
  const sendCode = (email: string, type = "sign-in") => post("/email-otp/send-verification-otp", { email, type });
  const enterCode = (email: string, otp: string) => post("/sign-in/email-otp", { email, otp });
  const lastCode = () => String(vi.mocked(sendLoginCode).mock.lastCall?.[2]);
  const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

  beforeEach(() => { vi.mocked(sendLoginCode).mockClear(); });

  it("doğru kodla girer, aynı kod ikinci kez geçmez", async () => {
    const { email } = await newUser();
    expect((await sendCode(email)).status).toBe(200);
    expect(lastCode()).toMatch(/^\d{6}$/);
    const response = await enterCode(email, lastCode());
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join()).toContain("session_token=");
    expect((await enterCode(email, lastCode())).status).toBe(400);
  });

  it("yanlış kodu denetim kaydına başarılı giriş diye yazmaz", async () => {
    const { email } = await newUser();
    await sendCode(email);
    await query(`delete from "auditLog"`);
    await enterCode(email, wrong(lastCode()));
    await enterCode(email, lastCode());
    const actions = await query<{ action: string }>(`select "action" from "auditLog" order by "createdAt"`);
    expect(actions.map((row) => row.action)).toEqual(["auth.login.code.failed", "auth.login.code"]);
  });

  it("kodu veritabanında açık saklamaz", async () => {
    const { email } = await newUser();
    await sendCode(email);
    const rows = await query<{ value: string }>(`select "value" from "verification" where "identifier" like $1`, [`%${email}`]);
    expect(rows).toHaveLength(1);
    expect(rows[0].value).not.toContain(lastCode());
  });

  it("3 yanlış denemeden sonra doğru kodu da reddeder", async () => {
    const { email } = await newUser();
    await sendCode(email);
    for (let attempt = 0; attempt < 3; attempt++) expect((await enterCode(email, wrong(lastCode()))).status).toBe(400);
    expect((await enterCode(email, lastCode())).status).toBe(403);
  });

  it("süresi dolmuş kodu reddeder", async () => {
    const { email } = await newUser();
    await sendCode(email);
    await query(`update "verification" set "expiresAt" = now() - interval '1 minute' where "identifier" like $1`, [`%${email}`]);
    expect((await enterCode(email, lastCode())).status).toBe(400);
  });

  it("hesabı olmayan adrese kod göndermez, bunu belli etmez, hesap açmaz", async () => {
    const email = "kayitsiz@test.dev";
    const known = await sendCode((await newUser()).email);
    vi.mocked(sendLoginCode).mockClear();
    const unknown = await sendCode(email);
    expect([unknown.status, await unknown.json()]).toEqual([known.status, await known.json()]);
    expect(sendLoginCode).not.toHaveBeenCalled();
    expect((await enterCode(email, "123456")).status).toBe(400);
    expect(await query(`select 1 from "user" where "email" = $1`, [email])).toHaveLength(0);
  });

  it("iki adımlı doğrulama açıksa oturum açmaz, ikinci adımı ister", async () => {
    const { id, email } = await newUser();
    await query(`update "user" set "twoFactorEnabled" = true where "id" = $1`, [id]);
    await query(`delete from "session" where "userId" = $1`, [id]);
    await sendCode(email);
    const response = await enterCode(email, lastCode());
    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await query(`select 1 from "session" where "userId" = $1`, [id])).toHaveLength(0);
  });

  it("bir adrese 15 dakikada en çok 5 kod gönderir", async () => {
    const { email } = await newUser();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) statuses.push((await sendCode(attempt % 2 ? email.toUpperCase() : email)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("kod yalnızca giriş için istenebilir, eklentinin diğer uçları kapalıdır", async () => {
    const { email } = await newUser();
    expect((await sendCode(email, "forget-password")).status).toBe(400);
    for (const path of ["/email-otp/reset-password", "/email-otp/request-password-reset", "/forget-password/email-otp", "/email-otp/verify-email", "/email-otp/check-verification-otp", "/email-otp/change-email", "/email-otp/request-email-change"]) {
      expect((await post(path, { email, otp: "123456", password: PASSWORD })).status, path).toBe(404);
    }
  });
});

describe("demo hesabı koruması", () => {
  const blocked: [string, Record<string, unknown>][] = [
    ["/delete-user", { password: DEMO_ACCOUNT.password }],
    ["/two-factor/enable", { password: DEMO_ACCOUNT.password }],
    ["/two-factor/disable", { password: DEMO_ACCOUNT.password }],
    ["/admin/impersonate-user", { userId: "x" }],
    ["/admin/set-role", { userId: "x", role: "admin" }],
    ["/admin/ban-user", { userId: "x" }],
    ["/admin/remove-user", { userId: "x" }],
    ["/admin/set-user-password", { userId: "x", newPassword: "YeniGucluParola123" }],
  ];

  it.each(blocked)("demo kullanıcı için %s reddedilir", async (path, body) => {
    const cookie = await sessionCookie(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password);
    const response = await post(path, body, { cookie });
    expect(response.status).toBe(403);
    expect(((await response.json()) as { message: string }).message).toContain("demo hesabında kapalı");
  });

  it("demo kullanıcı parola değiştirme uç noktasından da geçemez", async () => {
    await signIn(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password);
    const response = await changePassword(new Request("http://localhost:3000/x", { method: "POST", body: JSON.stringify({ currentPassword: DEMO_ACCOUNT.password, newPassword: "YeniGucluParola123" }) }));
    expect(response.status).toBe(403);
  });

  it("diğer kullanıcılar aynı yolları kullanmaya devam eder", async () => {
    const { email } = await newUser();
    const cookie = await sessionCookie(email);
    const response = await post("/two-factor/enable", { password: PASSWORD }, { cookie });
    expect(response.status).toBe(200);
  });
});

describe("hesap bazlı kilit", () => {
  const wrong = (email: string) => post("/sign-in/email", { email, password: "YanlisParola12345" });

  it("10 hatalı denemeden sonra doğru parolayı da reddeder, diğer hesabı etkilemez", async () => {
    const [victim, other] = [await newUser(), await newUser()];
    for (let attempt = 0; attempt < 10; attempt++) expect((await wrong(victim.email)).status).toBe(401);

    expect((await post("/sign-in/email", { email: victim.email, password: PASSWORD })).status).toBe(429);
    expect((await wrong(victim.email)).status).toBe(429);
    expect((await post("/sign-in/email", { email: other.email, password: PASSWORD })).status).toBe(200);
  });

  it("başka sayaçların süresi dolunca kilit silinmez", async () => {
    const { email } = await newUser();
    for (let attempt = 0; attempt < 10; attempt++) await wrong(email);
    await query(`update "rateLimit" set "lastRequest" = $1 where "key" = $2`, [Date.now() - 5 * 60 * 1000, `login-failures:${email}`]);
    // Süresi dolmuş bir sayacı olan ziyaretçi yeniden gelince eklenti eski satırları temizler.
    const visit = () => post("/sign-in/email", { email: "ziyaretci@test.dev", password: PASSWORD }, { "x-forwarded-for": "10.9.9.9" });
    await visit();
    await query(`update "rateLimit" set "lastRequest" = $1 where "key" like '10.9.9.9%'`, [Date.now() - 2 * 60 * 60 * 1000]);
    await visit();
    expect((await post("/sign-in/email", { email, password: PASSWORD })).status).toBe(429);
  });

  it("başarılı giriş sayacı sıfırlar", async () => {
    const { email } = await newUser();
    for (let attempt = 0; attempt < 9; attempt++) await wrong(email);
    expect((await post("/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
    for (let attempt = 0; attempt < 9; attempt++) expect((await wrong(email)).status).toBe(401);
    expect((await post("/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
  });

  it("süre dolunca kilit kalkar", async () => {
    const { email } = await newUser();
    for (let attempt = 0; attempt < 10; attempt++) await wrong(email);
    await query(`update "rateLimit" set "lastRequest" = $1 where "key" = $2`, [Date.now() - 16 * 60 * 1000, `login-failures:${email}`]);
    expect((await post("/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
  });

  it("demo hesabı kilitlenmez", async () => {
    for (let attempt = 0; attempt < 12; attempt++) await wrong(DEMO_ACCOUNT.email);
    expect((await post("/sign-in/email", { email: DEMO_ACCOUNT.email, password: DEMO_ACCOUNT.password })).status).toBe(200);
  });
});

describe("hız sınırı kuralları", () => {
  it("kayıt IP başına saatte 5 ile sınırlıdır", async () => {
    const headers = { "x-forwarded-for": "198.51.100.20" };
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      statuses.push((await post("/sign-up/email", { email: `sinir${++counter}@test.dev`, password: PASSWORD, name: "Test" }, headers)).status);
    }
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses[5]).toBe(429);
  });

  it("doğrulama e-postası IP başına saatte 3 ile sınırlıdır", async () => {
    const headers = { "x-forwarded-for": "198.51.100.21" };
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 4; attempt++) statuses.push((await post("/send-verification-email", { email: "yok@test.dev" }, headers)).status);
    expect(statuses[3]).toBe(429);
    expect(statuses.slice(0, 3)).not.toContain(429);
  });
});

describe("parola geçmişi", () => {
  it("mevcut parolanın tekrarını reddeder, yenisini kabul eder", async () => {
    const { id } = await newUser();
    await expect(assertPasswordNotReused(id, PASSWORD)).rejects.toThrow("Son 5 parolandan");
    await expect(assertPasswordNotReused(id, "BambaskaParola12345")).resolves.toEqual(expect.any(String));
  });

  it("yalnızca son 5 parolayı saklar, aynısını iki kez yazmaz", async () => {
    const { id } = await newUser();
    for (const hash of ["h1", "h1", "h2", "h3", "h4", "h5", "h6", "h7"]) await archivePassword(id, hash);
    await archivePassword(id, null);
    const rows = await query(`select "hash" from "passwordHistory" where "userId" = $1`, [id]);
    expect(rows).toHaveLength(5);
  });

  it("parola değiştirince eskisi tekrar kullanılamaz", async () => {
    const { email } = await newUser();
    await signIn(email);
    const change = (currentPassword: string, newPassword: string) =>
      changePassword(new Request("http://localhost:3000/api/security/change-password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) }));

    expect((await change(PASSWORD, "YeniGucluParola123")).status).toBe(200);
    await signIn(email, "YeniGucluParola123");
    const reused = await change("YeniGucluParola123", PASSWORD);
    expect(reused.status).toBe(400);
    expect(((await reused.json()) as { error: string }).error).toContain("Son 5 parolandan");
  });

  it("parola değiştirme sınırı kitaplığın kendi adresinden aşılamaz", async () => {
    const { email } = await newUser();
    const cookie = await sessionCookie(email);
    expect((await post("/change-password", { currentPassword: PASSWORD, newPassword: "YeniGucluParola123" }, { cookie })).status).toBe(404);
  });

  it("mevcut parola yanlışsa geçmiş kontrolüne geçmeden genel hata döner", async () => {
    const { email } = await newUser();
    await signIn(email);
    const change = (currentPassword: string, newPassword: string) =>
      changePassword(new Request("http://localhost:3000/api/security/change-password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) }));

    // Yeni parola mevcut parolayla aynı: yanlış mevcut parolayla bu bilgi sızmamalı.
    const wrong = await change("YanlisParola12345", PASSWORD);
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { error: string }).error).not.toContain("Son 5 parolandan");

    const right = await change(PASSWORD, PASSWORD);
    expect(((await right.json()) as { error: string }).error).toContain("Son 5 parolandan");
  });

  it("kullanıcı başına 15 dakikada 10 denemeye izin verir", async () => {
    const { email } = await newUser();
    await signIn(email);
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 12; attempt++) {
      const response = await changePassword(new Request("http://localhost:3000/api/security/change-password", { method: "POST", body: JSON.stringify({ currentPassword: "YanlisParola12345", newPassword: "YeniGucluParola123" }) }));
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 10).every((status) => status === 400)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it("oturum yoksa parola değiştirmez", async () => {
    const response = await changePassword(new Request("http://localhost:3000/x", { method: "POST", body: "{}" }));
    expect(response.status).toBe(401);
  });
});

describe("parola sızıntı kontrolü", () => {
  const password = "SizmisParola123";
  const hash = createHash("sha1").update(password).digest("hex").toUpperCase();

  async function check(reply: () => Promise<Response>) {
    const actual = await vi.importActual<typeof import("@/lib/compromised-password")>("@/lib/compromised-password");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(reply);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      return { result: await actual.assertPasswordNotCompromised(password).then(() => "geçti", (error: Error) => error.message), calls: fetchMock.mock.calls };
    } finally {
      fetchMock.mockRestore();
      log.mockRestore();
    }
  }

  it("listedeki parolayı reddeder, servise yalnızca özetin ilk 5 karakterini yollar", async () => {
    const { result, calls } = await check(async () => new Response(`${"0".repeat(35)}:4\r\n${hash.slice(5)}:12\r\n`));
    expect(result).toContain("sızmış");
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
    expect(JSON.stringify(calls)).not.toContain(hash.slice(5));
  });

  it("listede olmayanı ve dolgu satırını kabul eder", async () => {
    expect((await check(async () => new Response(`${"0".repeat(35)}:4\r\n${hash.slice(5)}:0`))).result).toBe("geçti");
  });

  it("servis çalışmazsa kullanıcıyı engellemez", async () => {
    expect((await check(async () => new Response("", { status: 503 }))).result).toBe("geçti");
    expect((await check(async () => { throw new Error("zaman aşımı"); })).result).toBe("geçti");
  });

  it("kayıt, sıfırlama ve parola değiştirmede çalışır", async () => {
    const { email } = await newUser();
    await signIn(email);
    vi.mocked(assertPasswordNotCompromised).mockClear();
    await post("/sign-up/email", { email: `sizinti${++counter}@test.dev`, password, name: "Test" });
    await post("/reset-password", { token: "yok", newPassword: password });
    await changePassword(new Request("http://localhost:3000/api/security/change-password", { method: "POST", body: JSON.stringify({ currentPassword: PASSWORD, newPassword: password }) }));
    expect(vi.mocked(assertPasswordNotCompromised).mock.calls).toEqual([[password], [password], [password]]);
  });
});

describe("hesap: bot koruması", () => {
  beforeEach(() => { vi.stubEnv("NEXT_PUBLIC_BOT_PROTECTION", "1"); vi.mocked(checkBotId).mockClear(); });
  afterEach(() => { vi.unstubAllEnvs(); vi.mocked(checkBotId).mockResolvedValue({ isBot: false } as never); });

  it("botu kayıt, giriş ve mail gönderen uçlarda durdurur", async () => {
    vi.mocked(checkBotId).mockResolvedValue({ isBot: true } as never);
    for (const path of BOT_PROTECTED_PATHS) {
      const response = await post(path, { email: "bot@test.dev", password: PASSWORD, name: "Bot", otp: "123456", type: "sign-in" });
      expect(response.status, path).toBe(403);
    }
    expect(await query(`select 1 from "user" where "email" = 'bot@test.dev'`)).toHaveLength(0);
  });

  it("insanı ve kontrol servisi çalışmazken kimseyi engellemez", async () => {
    await newUser();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(checkBotId).mockRejectedValue(new Error("servis yok"));
    await newUser();
    expect(checkBotId).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it("Vercel dışında çalışmaz", async () => {
    vi.stubEnv("NEXT_PUBLIC_BOT_PROTECTION", "");
    await newUser();
    expect(checkBotId).not.toHaveBeenCalled();
  });
});

describe("bilinen cihazlar", () => {
  it("ilk cihazda ve tanıdık cihazda bildirim göndermez, yeni cihazda gönderir", async () => {
    const { id, email } = await newUser();
    await query(`delete from "knownDevice" where "userId" = $1`, [id]);
    vi.mocked(sendNewDeviceAlert).mockClear();
    const device = { userId: id, userAgent: "Firefox", ipAddress: "10.0.0.1" };

    await registerLoginDevice(device);
    await registerLoginDevice(device);
    expect(sendNewDeviceAlert).not.toHaveBeenCalled();

    await registerLoginDevice({ ...device, userAgent: "Chrome" });
    expect(sendNewDeviceAlert).toHaveBeenCalledExactlyOnceWith(email, "Test", "Chrome");
  });

  it("IP'nin son bölümünü saklamaz, aynı ağı aynı cihaz sayar", async () => {
    const { id } = await newUser();
    await query(`delete from "knownDevice" where "userId" = $1`, [id]);
    await registerLoginDevice({ userId: id, userAgent: "Firefox", ipAddress: "1.2.3.4, 9.9.9.9" });
    await registerLoginDevice({ userId: id, userAgent: "Firefox", ipAddress: "1.2.3.200" });
    const rows = await query<{ ipAddress: string }>(`select "ipAddress" from "knownDevice" where "userId" = $1`, [id]);
    expect(rows).toEqual([{ ipAddress: "1.2.3" }]);
  });
});

describe("yetki sınırları", () => {
  it("oturum olmadan izin ve istemci silinemez", async () => {
    expect((await revokeConsent(new Request("http://x"), params("yok"))).status).toBe(401);
    expect((await deleteClient({} as NextRequest, params("yok"))).status).toBe(403);
  });

  it("yetkisi alınan yönetici o anda durur, başka siteden gelen istek kabul edilmez", async () => {
    const [chief, target] = [await newUser(), await newUser()];
    await query(`update "user" set "role" = 'admin' where "id" = $1`, [chief.id]);
    await signIn(chief.email);
    const block = () => manage(new Request("http://localhost:3000/x", { method: "POST", body: JSON.stringify({ kind: "user", id: target.id, disabled: true }) }));
    requestHeaders.current.set("origin", "https://musteri.test");
    expect((await block()).status).toBe(403);
    expect((await closeSessions(new Request("http://localhost:3000/x", { method: "POST", body: JSON.stringify({ action: "all" }) }))).status).toBe(401);
    requestHeaders.current.set("origin", "http://localhost:3000");
    expect((await block()).status).toBe(200);
    await query(`update "user" set "role" = 'user' where "id" = $1`, [chief.id]);
    expect((await block()).status).toBe(403);
  });

  it("başkasının OAuth iznini iptal edemez", async () => {
    const [owner, attacker] = [await newUser(), await newUser()];
    const clientId = await newClient(owner.id);
    const consentId = randomUUID();
    await query(`insert into "oauthConsent" ("id", "clientId", "userId", "createdAt", "updatedAt") values ($1, $2, $3, now(), now())`, [consentId, clientId, owner.id]);

    await signIn(attacker.email);
    expect((await revokeConsent(new Request("http://x"), params(consentId))).status).toBe(404);
    expect(await query(`select 1 from "oauthConsent" where "id" = $1`, [consentId])).toHaveLength(1);

    await signIn(owner.email);
    expect((await revokeConsent(new Request("http://x"), params(consentId))).status).toBe(200);
    expect(await query(`select 1 from "oauthConsent" where "id" = $1`, [consentId])).toHaveLength(0);
  });

  it("başkasının OAuth istemcisini silemez", async () => {
    const [owner, attacker] = [await newUser(), await newUser()];
    const clientId = await newClient(owner.id);
    // İkisi de yönetici: rol tek başına yetmez, uygulama kendisinin olmalı.
    await query(`update "user" set "role" = 'admin' where "id" = any($1)`, [[owner.id, attacker.id]]);

    await signIn(attacker.email);
    expect((await deleteClient({} as NextRequest, params(clientId))).status).toBe(404);
    expect(await query(`select 1 from "oauthClient" where "clientId" = $1`, [clientId])).toHaveLength(1);

    await signIn(owner.email);
    expect((await deleteClient({} as NextRequest, params(clientId))).status).toBe(204);
  });
});

describe("yardımcılar", () => {
  it("parseList her biçimi diziye çevirir", () => {
    expect(parseList(["a", 1])).toEqual(["a", "1"]);
    expect(parseList('["a","b"]')).toEqual(["a", "b"]);
    expect(parseList("bozuk")).toEqual([]);
    expect(parseList('{"a":1}')).toEqual([]);
    expect(parseList(null)).toEqual([]);
  });

  it("e-postada kullanıcı adındaki HTML çalışmaz, bağlantı bozulmaz", () => {
    const content = { title: "Başlık", name: `<img src=x onerror="a">`, text: "Metin", button: "Aç", url: "https://ornek.com/?a=1&b=2", note: "Not" };
    const html = emailHtml(content, "https://ornek.com");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain('href="https://ornek.com/?a=1&amp;b=2"');
    expect(emailText(content)).toContain("Aç: https://ornek.com/?a=1&b=2");
  });

  it("bütün tarih sütunları saat dilimlidir", async () => {
    const naive = await query(
      `select "table_name", "column_name" from information_schema.columns where "table_schema" = 'public' and "data_type" = 'timestamp without time zone'`,
    );
    expect(naive).toEqual([]);
  });

  it("isAdminUser yalnızca admin rolünü kabul eder", () => {
    expect(isAdminUser({ id: "1", role: "admin" })).toBe(true);
    expect(isAdminUser({ id: "1", role: "user" })).toBe(false);
  });

  it("denetim kaydı yazar, veritabanı hatasında isteği düşürmez", async () => {
    const action = `test.${randomUUID()}`;
    await recordAudit({ action, targetType: "test" });
    expect(await query(`select "targetType" from "auditLog" where "action" = $1`, [action])).toEqual([{ targetType: "test" }]);

    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordAudit({ action: "test.fk", userId: "olmayan-kullanici" })).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe("bağlı projeye giriş", () => {
  const CALLBACK = "https://gate.test/gate/callback";

  /** Bir projenin yaptığı gibi baştan sona giriş yapar: izin adresi → giriş → onay → kod → jetonlar. */
  async function signInToApp(user: { id: string; email: string }) {
    await signIn(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password);
    const client = await auth.api.createOAuthClient({
      headers: requestHeaders.current,
      body: { client_name: "gate", redirect_uris: [CALLBACK], token_endpoint_auth_method: "client_secret_basic", scope: "openid profile email" },
    });
    const verifier = "v".repeat(64);
    const search = new URLSearchParams({
      response_type: "code", client_id: client.client_id, redirect_uri: CALLBACK, scope: "openid profile email", state: "durum", nonce: "tek",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    });
    const authorize = await auth.handler(new Request(`${BASE}/oauth2/authorize?${search}`, { headers: { "x-forwarded-for": uniqueIp() } }));
    const loginQuery = new URL(authorize.headers.get("location")!, BASE).search.slice(1);

    const login = await post("/sign-in/email", { email: user.email, password: PASSWORD, oauth_query: loginQuery });
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const { url: consentUrl } = (await login.json()) as { url: string };
    const consent = await post("/oauth2/consent", { accept: true, oauth_query: new URL(consentUrl, BASE).search.slice(1) }, { cookie });
    const { url: callbackUrl } = (await consent.json()) as { url: string };
    const code = new URL(callbackUrl).searchParams.get("code")!;

    const response = await auth.handler(new Request(`${BASE}/oauth2/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": uniqueIp(),
        authorization: `Basic ${Buffer.from(`${client.client_id}:${client.client_secret}`).toString("base64")}`,
      },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: CALLBACK, code_verifier: verifier }),
    }));
    expect(response.status).toBe(200);
    return (await response.json()) as { access_token: string; id_token: string; expires_in: number };
  }

  it("yönetici olmayan kişi uygulama ekleyemez", async () => {
    const { email } = await newUser();
    const cookie = await sessionCookie(email);
    const response = await post("/oauth2/create-client", { client_name: "sahte", redirect_uris: ["https://kotu.test/x"] }, { cookie });
    expect(response.status).toBe(401);
  });

  const userInfo = (token: string) =>
    auth.handler(new Request(`${BASE}/oauth2/userinfo`, { headers: { authorization: `Bearer ${token}`, "x-forwarded-for": uniqueIp() } }));
  const claimsOf = (idToken: string) => JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString()) as Record<string, unknown>;

  it("rolü bildirir ve rol değişince yenisini söyler", async () => {
    const user = await newUser();
    const tokens = await signInToApp(user);
    expect(claimsOf(tokens.id_token)).toMatchObject({ sub: user.id, email: user.email, role: "user", nonce: "tek" });
    expect(tokens.expires_in).toBe(8 * 60 * 60);

    await query(`update "user" set "role" = 'admin' where "id" = $1`, [user.id]);
    expect(await (await userInfo(tokens.access_token)).json()).toMatchObject({ sub: user.id, role: "admin" });
  });

  it("oturumu kapanan ya da engellenen kişiyi reddeder", async () => {
    const first = await newUser();
    const closed = await signInToApp(first);
    expect((await userInfo(closed.access_token)).status).toBe(200);
    await query(`delete from "session" where "userId" = $1`, [first.id]);
    expect((await userInfo(closed.access_token)).status).toBe(401);

    const second = await newUser();
    const banned = await signInToApp(second);
    await query(`update "user" set "banned" = true where "id" = $1`, [second.id]);
    expect((await userInfo(banned.access_token)).status).toBe(401);
  });
});
