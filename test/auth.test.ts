import { beforeEach, describe, expect, it, vi } from "vitest";

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));

vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
  cookies: async () => ({ get: () => undefined, set: () => {}, getAll: () => [] }),
}));
vi.mock("@/lib/email", () => ({
  sendNewDeviceAlert: vi.fn(async () => {}),
  sendPasswordResetEmail: vi.fn(async () => {}),
  sendVerificationEmail: vi.fn(async () => {}),
}));

import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { DELETE as deleteClient } from "@/app/api/oauth-clients/[id]/route";
import { DELETE as revokeConsent } from "@/app/api/permissions/[id]/route";
import { POST as changePassword } from "@/app/api/security/change-password/route";
import { recordAudit } from "@/lib/audit";
import { auth, isAdminUser } from "@/lib/auth";
import { socialErrorMessage } from "@/lib/auth-errors";
import { DEMO_ACCOUNT, parseList, query } from "@/lib/db";
import { registerLoginDevice } from "@/lib/device-security";
import { sendNewDeviceAlert } from "@/lib/email";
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
  async function githubSignIn(id: number, email: string, verified: boolean) {
    const start = await post("/sign-in/social", { provider: "github", callbackURL: "/dashboard", errorCallbackURL: "/login" });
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
      return { url, location: response.headers.get("location") };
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

  it("adresteki bilinmeyen hata kodunu ekrana yazmaz", () => {
    expect(socialErrorMessage(null)).toBeNull();
    expect(socialErrorMessage("access_denied")).toBe("Giriş izni verilmedi.");
    for (const code of ["parolani-su-siteye-yaz", "constructor"]) expect(socialErrorMessage(code)).toBe("İşlem tamamlanamadı. Tekrar dene.");
  });
});

describe("demo hesabı koruması", () => {
  const blocked: [string, Record<string, unknown>][] = [
    ["/change-password", { currentPassword: DEMO_ACCOUNT.password, newPassword: "YeniGucluParola123" }],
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
    expect((await deleteClient({} as NextRequest, params("yok"))).status).toBe(401);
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
