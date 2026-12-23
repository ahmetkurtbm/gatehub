import { beforeEach, describe, expect, it, vi } from "vitest";

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));

vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
  cookies: async () => ({ get: () => undefined, set: () => {}, getAll: () => [] }),
}));
vi.mock("@/lib/compromised-password", () => ({ assertPasswordNotCompromised: vi.fn(async () => {}) }));

import { createHash } from "node:crypto";
import { signJWT } from "better-auth/crypto";
import { GET as siteInfo } from "@/app/api/site-info/route";
import { DELETE as deleteSiteRoute, PATCH as patchSite } from "@/app/api/sites/[id]/route";
import { GET as getLogo, PUT as putLogo } from "@/app/api/sites/[id]/logo/route";
import { DELETE as deleteBackground, GET as getBackground, PUT as putBackground } from "@/app/api/sites/[id]/background/route";
import { DELETE as deleteMember, POST as postMember, PUT as putMember } from "@/app/api/sites/[id]/members/route";
import { POST as addSite } from "@/app/api/sites/route";
import { DELETE as deleteClient, PATCH as patchClient } from "@/app/api/oauth-clients/[id]/route";
import { auth } from "@/lib/auth";
import { DEMO_ACCOUNT, query } from "@/lib/db";
import { emailHtml } from "@/lib/email-template";
import { parseSiteInput } from "@/lib/site-input";
import { findSite, recordJoin, requestSite, siteAccess } from "@/lib/sites";

const BASE = "http://localhost:3000/api/auth";
const PASSWORD = "GucluParola12345";
let requests = 0;
let counter = 0;
const uniqueIp = () => `10.5.${Math.floor(++requests / 250)}.${(requests % 250) + 1}`;
const cookiesOf = (response: Response) => response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (body: unknown) => new Request("http://localhost:3000/x", { method: "POST", body: JSON.stringify(body) });

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return auth.handler(new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": uniqueIp(), ...headers },
    body: JSON.stringify(body),
  }));
}

async function newUser() {
  const email = `uye${++counter}@test.dev`;
  const response = await post("/sign-up/email", { email, password: PASSWORD, name: "Üye" });
  expect(response.status).toBe(200);
  return { email, password: PASSWORD };
}

async function signIn({ email, password }: { email: string; password: string }) {
  requestHeaders.current = new Headers({ cookie: cookiesOf(await post("/sign-in/email", { email, password })), origin: "http://localhost:3000" });
}

const settings = (over: Record<string, unknown> = {}) => ({ name: "Ayşe Diyet", url: `https://site${++counter}.test`, color: "#7a1f5c", membership: "open", publicPaths: ["/", "/hakkimda"], ...over });

type NewSite = { id: string; clientId: string; clientSecret: string; url: string };
async function newSite(over: Record<string, unknown> = {}): Promise<NewSite> {
  await signIn(DEMO_ACCOUNT);
  const input = settings(over);
  const response = await addSite(json(input));
  expect(response.status).toBe(200);
  return { ...(await response.json()), url: input.url } as NewSite;
}

const verifier = "v".repeat(64);
/** gate'in yaptığı gibi giriş yapar. İzin yoksa kişinin yönlendirildiği adresi döner. */
async function enter(site: NewSite, user: { email: string; password: string }) {
  const search = new URLSearchParams({
    response_type: "code", client_id: site.clientId, redirect_uri: `${site.url}/gate/callback`, scope: "openid profile email", state: "durum", nonce: "tek",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  });
  const authorize = await auth.handler(new Request(`${BASE}/oauth2/authorize?${search}`, { headers: { "x-forwarded-for": uniqueIp() } }));
  const oauth_query = new URL(authorize.headers.get("location")!, BASE).search.slice(1);
  const login = await post("/sign-in/email", { ...user, oauth_query });
  const { url } = (await login.json()) as { url: string };
  const next = new URL(url, BASE);
  const code = next.searchParams.get("code");
  return { next, cookie: cookiesOf(login), code };
}

const exchange = (site: NewSite, code: string) => auth.handler(new Request(`${BASE}/oauth2/token`, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": uniqueIp(), authorization: `Basic ${Buffer.from(`${site.clientId}:${site.clientSecret}`).toString("base64")}` },
  body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: `${site.url}/gate/callback`, code_verifier: verifier }),
}));

async function tokensFor(site: NewSite, user: { email: string; password: string }) {
  const { code } = await enter(site, user);
  expect(code).toBeTruthy();
  const response = await exchange(site, code!);
  expect(response.status).toBe(200);
  const tokens = (await response.json()) as { access_token: string; id_token: string };
  return { token: tokens.access_token, role: JSON.parse(Buffer.from(tokens.id_token.split(".")[1], "base64url").toString()).role as string };
}

const userInfo = (token: string) => auth.handler(new Request(`${BASE}/oauth2/userinfo`, { headers: { authorization: `Bearer ${token}`, "x-forwarded-for": uniqueIp() } }));

async function setMember(site: NewSite, email: string, role: "user" | "admin", blocked = false) {
  await signIn(DEMO_ACCOUNT);
  const added = await postMember(json({ email, role }), params(site.id));
  expect([200, 409]).toContain(added.status);
  expect((await putMember(json({ email, role, blocked }), params(site.id))).status).toBe(200);
}

beforeEach(() => { requestHeaders.current = new Headers(); });

describe("siteye giriş", () => {
  it("açık siteye ilk girişte üye olur, izin ekranı çıkmaz", async () => {
    const site = await newSite();
    const user = await newUser();
    const { token, role } = await tokensFor(site, user);
    expect(role).toBe("user");
    expect(await (await userInfo(token)).json()).toMatchObject({ email: user.email, role: "user" });
    expect(await query(`select "role" from "siteMember" where "siteId" = $1 and "email" = $2 and "joinedAt" is not null`, [site.id, user.email])).toHaveLength(1);
  });

  it("bir sitenin yöneticisi diğer sitede yalnızca üyedir ve auth yöneticisi olmaz", async () => {
    const [diyet, esnaf] = [await newSite(), await newSite()];
    const user = await newUser();
    await setMember(diyet, user.email.toUpperCase(), "admin");
    expect((await tokensFor(diyet, user)).role).toBe("admin");
    expect((await tokensFor(esnaf, user)).role).toBe("user");
    await signIn(user);
    expect((await addSite(json(settings()))).status).toBe(403);
  });

  it("auth yöneticisi bütün sitelerin yöneticisidir", async () => {
    expect((await tokensFor(await newSite({ membership: "invite" }), DEMO_ACCOUNT)).role).toBe("admin");
  });

  it("davetli siteye yalnızca davet edilen girer", async () => {
    const site = await newSite({ membership: "invite" });
    const [guest, stranger] = [await newUser(), await newUser()];
    await setMember(site, guest.email, "user");
    expect((await tokensFor(site, guest)).role).toBe("user");

    const refused = await enter(site, stranger);
    expect(refused.next.pathname).toBe("/access");
    expect(refused.code).toBeNull();
    // Reddedilen kişi ara adımı atlamayı denese de içeri giremez.
    for (const step of [{ postLogin: true }, { selected: true }]) {
      const again = await post("/oauth2/continue", { ...step, oauth_query: refused.next.search.slice(1) }, { cookie: refused.cookie });
      expect(new URL(((await again.json()) as { url: string }).url, BASE).pathname).toBe("/access");
    }
  });

  it("izin, kod alındıktan sonra kaldırılırsa kod işe yaramaz", async () => {
    const site = await newSite();
    const user = await newUser();
    const { code } = await enter(site, user);
    await setMember(site, user.email, "user", true);
    expect((await exchange(site, code!)).status).toBe(403);
  });

  it("engellenen, çıkarılan ve kapanan sitedeki kişinin oturumu biter", async () => {
    const site = await newSite();
    const [blocked, removed, last] = [await newUser(), await newUser(), await newUser()];
    const [first, second, third] = [await tokensFor(site, blocked), await tokensFor(site, removed), await tokensFor(site, last)];

    await setMember(site, blocked.email, "user", true);
    expect((await userInfo(first.token)).status).toBe(401);
    expect((await deleteMember(json({ email: removed.email }), params(site.id))).status).toBe(200);
    expect((await userInfo(second.token)).status).toBe(401);
    expect((await userInfo(third.token)).status).toBe(200);

    expect((await patchSite(json({ open: false }), params(site.id))).status).toBe(200);
    expect((await userInfo(third.token)).status).toBe(401);
    expect((await enter(site, last)).next.pathname).toBe("/access");
  });

  it("rol değişince yenisini söyler", async () => {
    const site = await newSite();
    const user = await newUser();
    const { token } = await tokensFor(site, user);
    await setMember(site, user.email, "admin");
    expect(await (await userInfo(token)).json()).toMatchObject({ role: "admin" });
  });

  it("doğrulanmamış e-posta canlıda siteye giremez", async () => {
    const site = (await findSite("id", (await newSite()).id))!;
    vi.stubEnv("DATABASE_URL", "postgres://yok");
    try { expect(await siteAccess(site, { email: "a@b.co", emailVerified: false }, false)).toMatchObject({ refusal: "unverified" }); }
    finally { vi.unstubAllEnvs(); }
  });

  it("hesabını silen kişinin üyeliği de silinir, engeli kalır", async () => {
    const [site, other] = [await newSite(), await newSite()];
    const user = await newUser();
    await tokensFor(site, user);
    await setMember(other, user.email, "user", true);
    await signIn(user);
    expect((await post("/delete-user", { password: PASSWORD }, { cookie: requestHeaders.current.get("cookie")! })).status).toBe(200);
    expect(await query(`select "siteId" from "siteMember" where "email" = $1`, [user.email])).toEqual([{ siteId: other.id }]);
  });
});

describe("davetin korunması", () => {
  async function invited() {
    const site = await newSite({ membership: "invite" });
    const user = await newUser();
    await query(`update "user" set "emailVerified" = false where "email" = $1`, [user.email]);
    await setMember(site, user.email, "admin");
    const token = await signJWT({ email: user.email }, "test-only-secret-not-used-anywhere-else-demo", 3600);
    const passwords = () => query(`select 1 from "account" a join "user" u on u."id" = a."userId" where u."email" = $1`, [user.email]);
    const verify = (cookie = "") => auth.handler(new Request(`${BASE}/verify-email?token=${token}`, { headers: { cookie, "x-forwarded-for": uniqueIp() } }));
    return { site, user, passwords, verify };
  }

  it("önceden başkasının açtığı hesabın parolası, davetli doğrulayınca geçersiz olur", async () => {
    const { user, passwords, verify } = await invited();
    expect((await verify()).status).toBeLessThan(400);
    expect(await passwords()).toHaveLength(0);
    expect((await post("/sign-in/email", user)).status).toBe(401);
  });

  it("kaydı kendi yapan davetlinin parolası kalır", async () => {
    const { user, passwords, verify } = await invited();
    const signUp = await post("/sign-up/email", { email: `uye${++counter}@test.dev`, password: PASSWORD, name: "Üye" });
    // Başka adres için alınmış çerez işe yaramaz, bu yüzden aynı adresin çerezi ayrıca denenir.
    expect(cookiesOf(signUp)).toContain("auth.signed_up=");
    await query(`delete from "user" where "email" = $1`, [user.email]);
    const own = await post("/sign-up/email", { ...user, name: "Üye" });
    await query(`update "user" set "emailVerified" = false where "email" = $1`, [user.email]);
    await verify(cookiesOf(own));
    expect(await passwords()).toHaveLength(1);
  });

  it("adres önceden başkasınca kaydedildiyse davetlinin kendi kayıt denemesi o parolayı korumaz", async () => {
    const { user, passwords, verify } = await invited();
    const signUp = async () => cookiesOf(await post("/sign-up/email", { ...user, name: "Üye" }));
    await query(`delete from "user" where "email" = $1`, [user.email]);
    const cookie = await signUp();
    // Aynı adresin hesabını sonradan başkası açmış olsun: çerezdeki kimlik artık o hesabın değildir.
    await query(`delete from "user" where "email" = $1`, [user.email]);
    await signUp();
    await query(`update "user" set "emailVerified" = false where "email" = $1`, [user.email]);
    await verify(cookie);
    expect(await passwords()).toHaveLength(0);
  });

  it("ekleme formu engeli kaldırmaz, rolü düşürmez", async () => {
    const site = await newSite();
    await setMember(site, "eski@test.dev", "admin", true);
    expect((await postMember(json({ email: "eski@test.dev", role: "user" }), params(site.id))).status).toBe(409);
    expect(await query(`select "role", "blocked" from "siteMember" where "siteId" = $1`, [site.id])).toEqual([{ role: "admin", blocked: true }]);
  });

  it("davetli sitede listede olmayan kişi giriş anında eklenmez", async () => {
    const site = (await findSite("id", (await newSite({ membership: "invite" })).id))!;
    expect(await recordJoin(site, "cikarildi@test.dev")).toBe(false);
  });
});

describe("site yönetimi", () => {
  it("site eklemiş yöneticinin hesabı yarım silinmez", async () => {
    const owner = await newUser();
    await query(`update "user" set "role" = 'admin' where "email" = $1`, [owner.email]);
    await signIn(owner);
    expect((await addSite(json(settings()))).status).toBe(200);
    expect((await post("/delete-user", { password: PASSWORD }, { cookie: requestHeaders.current.get("cookie")! })).status).toBe(400);
    expect((await post("/sign-in/email", owner)).status).toBe(200);
  });

  it("başka adresten gelen yönetim isteğini durdurur", async () => {
    await signIn(DEMO_ACCOUNT);
    requestHeaders.current.set("origin", "https://musteri.test");
    expect((await addSite(json(settings()))).status).toBe(403);
  });

  it("yönetici olmayan hiçbir site ucunu kullanamaz", async () => {
    const site = await newSite();
    for (const headers of [new Headers(), null]) {
      if (headers) requestHeaders.current = headers; else await signIn(await newUser());
      const responses = await Promise.all([
        addSite(json(settings())), patchSite(json({ open: false }), params(site.id)), deleteSiteRoute(json({}), params(site.id)),
        putMember(json({ email: "a@b.co", role: "admin", blocked: false }), params(site.id)), deleteMember(json({ email: "a@b.co" }), params(site.id)),
        putLogo(new Request("http://x", { method: "PUT", body: "x" }), params(site.id)),
        putBackground(new Request("http://x", { method: "PUT", body: "x" }), params(site.id)), deleteBackground(new Request("http://x"), params(site.id)),
      ]);
      expect(responses.map((response) => response.status)).toEqual(Array(8).fill(403));
    }
  });

  it("var olan uygulamayı siteye çevirir, bağlantı bilgisi değişmez", async () => {
    await signIn(DEMO_ACCOUNT);
    const url = "https://eski.test";
    const client = await auth.api.createOAuthClient({ headers: requestHeaders.current, body: { client_name: "gate", redirect_uris: [`${url}/gate/callback`], scope: "openid profile email" } });
    const response = await addSite(json(settings({ url, clientId: client.client_id })));
    const created = (await response.json()) as NewSite;
    expect(created).toMatchObject({ clientId: client.client_id, clientSecret: null });
    expect((await tokensFor({ ...created, clientSecret: client.client_secret!, url }, await newUser())).role).toBe("user");

    await signIn(DEMO_ACCOUNT);
    expect((await addSite(json(settings({ clientId: client.client_id })))).status).toBe(409);
    expect((await deleteClient({} as never, params(client.client_id))).status).toBe(409);
    expect((await patchClient(json({ name: "x", redirectUri: "https://kotu.test" }) as never, params(client.client_id))).status).toBe(409);
  });

  it("açık site silinmez, kapalı site bağlantısıyla birlikte silinir", async () => {
    const site = await newSite();
    expect((await deleteSiteRoute(json({}), params(site.id))).status).toBe(409);
    await patchSite(json({ open: false }), params(site.id));
    expect((await deleteSiteRoute(json({}), params(site.id))).status).toBe(200);
    expect(await query(`select 1 from "oauthClient" where "clientId" = $1`, [site.clientId])).toHaveLength(0);
  });

  it("adres değişince giriş dönüşü de değişir", async () => {
    const site = await newSite();
    await patchSite(json(settings({ url: "https://yeni.test" })), params(site.id));
    expect((await tokensFor({ ...site, url: "https://yeni.test" }, await newUser())).role).toBe("user");
  });

  it("yalnızca gerçek PNG ve JPG kabul eder", async () => {
    const site = await newSite();
    const upload = (bytes: Uint8Array<ArrayBuffer>) => putLogo(new Request("http://x", { method: "PUT", body: bytes }), params(site.id));
    expect((await upload(new TextEncoder().encode("<svg onload=alert(1)>"))).status).toBe(400);
    expect((await upload(new Uint8Array(201 * 1024))).status).toBe(413);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    expect((await upload(png)).status).toBe(200);
    const logo = await getLogo(new Request("http://x"), params(site.id));
    expect(logo.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await logo.arrayBuffer())).toEqual(png);
  });

  it("arka plan resmi siteye özeldir, değişince adresi de değişir", async () => {
    const [site, other] = [await newSite(), await newSite()];
    const upload = (bytes: Uint8Array<ArrayBuffer>) => putBackground(new Request("http://x", { method: "PUT", body: bytes }), params(site.id));
    const version = async (id: string) => (await findSite("id", id))!.backgroundVersion;
    const jpg = (last: number) => new Uint8Array([0xff, 0xd8, 0xff, last]);
    expect((await upload(new Uint8Array(1025 * 1024))).status).toBe(413);
    expect((await upload(jpg(1))).status).toBe(200);
    const first = await version(site.id);
    expect(first).toMatch(/^[0-9a-f]{12}$/);
    expect(await version(other.id)).toBeNull();
    const image = await getBackground(new Request("http://x"), params(site.id));
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(jpg(1));
    expect((await getLogo(new Request("http://x"), params(site.id))).status).toBe(404);
    await upload(jpg(2));
    expect(await version(site.id)).not.toBe(first);
    expect((await deleteBackground(new Request("http://x"), params(site.id))).status).toBe(200);
    expect(await version(site.id)).toBeNull();
    expect((await getBackground(new Request("http://x"), params(site.id))).status).toBe(404);
  });

  it("gate'e yalnızca görünen bilgileri verir", async () => {
    const site = await newSite();
    const info = async (clientId: string) => siteInfo(new Request(`http://x/api/site-info?client_id=${clientId}`));
    expect(await (await info(site.clientId)).json()).toEqual({ name: "Ayşe Diyet", color: "#7a1f5c", open: true, publicPaths: ["/", "/hakkimda"], logo: null, background: null });
    expect((await info("yok")).status).toBe(404);
  });
});

describe("site bilgilerinin kontrolü", () => {
  const parse = (over: Record<string, unknown>) => () => parseSiteInput(settings(over));

  it("tehlikeli ya da okunmaz değerleri reddeder", () => {
    for (const name of ["", "x", 'a" <b@c.d>', "satır\r\nBcc: x@y.z", "a".repeat(61)]) expect(parse({ name }), name).toThrow();
    for (const url of ["http://ornek.com", "javascript:alert(1)", "https://a@b.com", "https://ornek.com/yol", "ornek.com"]) expect(parse({ url }), url).toThrow();
    for (const color of ["red", "#fff", "#ffff00", "#17713f;background:url(x)"]) expect(parse({ color }), color).toThrow();
    for (const path of ["/admin", "/ADMIN/x", "/api/public", "/gate", "/_next/data", "hakkimda", "//x", "/a/../admin", "/%61dmin", "/a*"]) expect(parse({ publicPaths: [path] }), path).toThrow();
  });

  it("adresleri sadeleştirir", () => {
    expect(parse({ publicPaths: [" /Blog/ ", "/blog", "", "/*", "/"], url: "https://Ornek.com/" })()).toMatchObject({ url: "https://ornek.com", publicPaths: ["/blog", "/*", "/"] });
  });
});

describe("siteye özel e-posta", () => {
  it("siteyi yalnızca auth'un kendi sayfasından anlar", async () => {
    const site = await newSite();
    requestHeaders.current = new Headers({ referer: `http://localhost:3000/login?client_id=${site.clientId}` });
    expect((await requestSite())?.id).toBe(site.id);
    requestHeaders.current = new Headers({ referer: `https://kotu.test/login?client_id=${site.clientId}` });
    expect(await requestSite()).toBeNull();
  });

  it("sitenin adıyla ve rengiyle görünür, auth'un resmi çıkmaz", () => {
    const html = emailHtml({ title: "Giriş kodun", name: "Ali", text: "Metin", code: "123456", note: "Not" }, "https://auth.test", { name: "Tom & Can", color: "#7a1f5c", logo: "https://auth.test/api/sites/1/logo?v=1" });
    expect(html).toContain("Tom &amp; Can");
    expect(html).toContain("#7a1f5c");
    expect(html).toContain("/api/sites/1/logo?v=1");
    expect(html).not.toContain("email-header.jpg");
  });
});
