import "server-only";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { isDemoMode, parseList, query } from "@/lib/db";
import type { SiteInput } from "@/lib/site-input";

export type Site = SiteInput & { id: string; clientId: string; open: boolean; logoVersion: string | null; backgroundVersion: string | null };
export type SiteRole = "user" | "admin";
export type SiteMember = { email: string; name: string | null; role: SiteRole; blocked: boolean; joinedAt: Date | null };

type SiteRow = Omit<Site, "publicPaths"> & { publicPaths: string };

const COLUMNS = `"id", "clientId", "name", "url", "color", "open", "membership", "publicPaths", left(md5("logo"), 12) as "logoVersion", "backgroundVersion"`;
const toSite = (row: SiteRow): Site => ({ ...row, publicPaths: parseList(row.publicPaths) });

export async function listSites() {
  const rows = await query<SiteRow & { memberCount: number }>(
    `select ${COLUMNS}, (select count(*)::int from "siteMember" where "siteId" = "site"."id") as "memberCount" from "site" order by "createdAt"`,
  );
  return rows.map((row) => ({ ...toSite(row), memberCount: row.memberCount }));
}

export async function findSite(by: "id" | "clientId", value: string): Promise<Site | null> {
  const [row] = await query<SiteRow>(`select ${COLUMNS} from "site" where "${by}" = $1`, [value]);
  return row ? toSite(row) : null;
}

/** gate giriş dönüşünü hep bu adreste karşılar. */
export const callbackUrl = (siteUrl: string) => `${siteUrl}/gate/callback`;
export const logoUrl = (site: Site) => (site.logoVersion ? `/api/sites/${site.id}/logo?v=${site.logoVersion}` : null);
export const backgroundUrl = (site: Site) => (site.backgroundVersion ? `/api/sites/${site.id}/background?v=${site.backgroundVersion}` : null);

/**
 * Var olan bir uygulamayı siteye çevirir. "metadata" giriş anında kimlik kartına (ID token)
 * hangi sitenin rolünün yazılacağını söyler; dışarıdan değiştirilemez.
 */
export async function createSite(clientId: string, input: SiteInput) {
  const id = randomUUID();
  const rows = await query(
    `with "client" as (
       update "oauthClient" set "name" = $3, "redirectUris" = $8, "skipConsent" = true, "metadata" = $9::jsonb, "updatedAt" = now()
       where "clientId" = $2 returning "clientId")
     insert into "site" ("id", "clientId", "name", "url", "color", "membership", "publicPaths")
     select $1, "clientId", $3, $4, $5, $6, $7 from "client" returning "id"`,
    [id, clientId, input.name, input.url, input.color, input.membership, JSON.stringify(input.publicPaths), JSON.stringify([callbackUrl(input.url)]), JSON.stringify({ siteId: id })],
  );
  return rows.length > 0 ? id : null;
}

export async function updateSite(id: string, input: SiteInput) {
  const rows = await query(
    `with "changed" as (
       update "site" set "name" = $2, "url" = $3, "color" = $4, "membership" = $5, "publicPaths" = $6, "updatedAt" = now()
       where "id" = $1 returning "clientId")
     update "oauthClient" c set "name" = $2, "redirectUris" = $7, "updatedAt" = now() from "changed" where c."clientId" = "changed"."clientId" returning 1`,
    [id, input.name, input.url, input.color, input.membership, JSON.stringify(input.publicPaths), JSON.stringify([callbackUrl(input.url)])],
  );
  return rows.length > 0;
}

export async function setSiteOpen(id: string, open: boolean) {
  return (await query(`update "site" set "open" = $2, "updatedAt" = now() where "id" = $1 returning 1`, [id, open])).length > 0;
}

/** Yalnızca kapalı site silinir; üyeleri ve bağlantı bilgileri de gider, kişilerin hesapları kalır. */
export async function deleteSite(id: string) {
  const rows = await query(
    `with "gone" as (delete from "site" where "id" = $1 and not "open" returning "clientId")
     delete from "oauthClient" c using "gone" where c."clientId" = "gone"."clientId" returning 1`, [id]);
  return rows.length > 0;
}

/** Resmin sürümü adresinde yazar: resim değişince tarayıcı yenisini alır. Sütun adları yalnızca bu listeden gelir. */
export type SiteImage = "logo" | "background";

export async function saveImage(id: string, image: SiteImage, file: { bytes: Uint8Array; type: string } | null) {
  const bytes = file && Buffer.from(file.bytes);
  const version = image === "background" ? `, "backgroundVersion" = left(md5($2::bytea), 12)` : "";
  return (await query(`update "site" set "${image}" = $2, "${image}Type" = $3${version}, "updatedAt" = now() where "id" = $1 returning 1`, [id, bytes, file?.type ?? null])).length > 0;
}

export async function readImage(id: string, image: SiteImage) {
  const [row] = await query<{ bytes: Uint8Array | null; type: string | null }>(`select "${image}" as "bytes", "${image}Type" as "type" from "site" where "id" = $1`, [id]);
  return row?.bytes && row.type ? { bytes: new Uint8Array(row.bytes), type: row.type } : null;
}

/* Üyeler */

/** `search` ad ya da e-postada aranır; liste en çok 200 kişi gösterir. */
export async function listMembers(siteId: string, search = "") {
  return query<SiteMember>(
    `select m."email", u."name", m."role", m."blocked", m."joinedAt" from "siteMember" m left join "user" u on u."email" = m."email"
     where m."siteId" = $1 and (strpos(m."email", lower($2)) > 0 or strpos(lower(coalesce(u."name", '')), lower($2)) > 0)
     order by m."role", m."createdAt" desc limit 200`, [siteId, search]);
}

/** Zaten listedeyse hiçbir şeyi değiştirmez ve false döner; ekleme formu bir engeli yanlışlıkla kaldıramaz. */
export async function addMember(siteId: string, email: string, role: SiteRole) {
  return (await query(`insert into "siteMember" ("siteId", "email", "role") values ($1, $2, $3) on conflict do nothing returning 1`, [siteId, email, role])).length > 0;
}

export async function updateMember(siteId: string, email: string, role: SiteRole, blocked: boolean) {
  return (await query(`update "siteMember" set "role" = $3, "blocked" = $4 where "siteId" = $1 and "email" = $2 returning 1`, [siteId, email, role, blocked])).length > 0;
}

export async function removeMember(siteId: string, email: string) {
  return (await query(`delete from "siteMember" where "siteId" = $1 and "email" = $2 returning 1`, [siteId, email])).length > 0;
}

/** Hesap silinince üyelikler de silinir. Engel kalır; yoksa kişi yeniden kaydolup engeli aşardı. */
export async function forgetMemberships(email: string) {
  await query(`delete from "siteMember" where "email" = $1 and not "blocked"`, [email.toLowerCase()]);
}

/* Giriş izni */

type Visitor = { email: string; emailVerified: boolean };
export type AccessRefusal = "closed" | "unverified" | "blocked" | "not-invited";
export type Access = { role: SiteRole; refusal?: undefined } | { role?: undefined; refusal: AccessRefusal };

/**
 * Kişi bu siteye girebilir mi, girerse rolü ne? auth yöneticisi bütün sitelerin yöneticisidir;
 * başka hiç kimsenin rolü bir siteden diğerine geçmez.
 * `isMember`: açık sitede üyelik ilk girişte oluşur; false ise "girerse ne olur" sorusudur.
 */
export async function siteAccess(site: Site, visitor: Visitor, isOwner: boolean): Promise<Access & { isMember: boolean }> {
  if (!site.open) return { refusal: "closed", isMember: false };
  if (isOwner) return { role: "admin", isMember: true };
  // Üyelik e-postayla tutulur: doğrulanmamış adres başkasının üyeliğini kullanabilirdi.
  if (!visitor.emailVerified && !isDemoMode()) return { refusal: "unverified", isMember: false };
  const [member] = await query<{ role: SiteRole; blocked: boolean; joinedAt: Date | null }>(
    `select "role", "blocked", "joinedAt" from "siteMember" where "siteId" = $1 and "email" = $2`, [site.id, visitor.email.toLowerCase()]);
  if (member?.blocked) return { refusal: "blocked", isMember: false };
  if (member) return { role: member.role, isMember: member.joinedAt !== null };
  return site.membership === "open" ? { role: "user", isMember: false } : { refusal: "not-invited", isMember: false };
}

/** İlk girişi yazar. Davetli sitede kişi tam o anda listeden çıkarıldıysa yeniden eklenmez, false döner. */
export async function recordJoin(site: Site, email: string) {
  const rows = site.membership === "invite"
    ? await query(`update "siteMember" set "joinedAt" = coalesce("joinedAt", now()) where "siteId" = $1 and "email" = $2 and not "blocked" returning 1`, [site.id, email.toLowerCase()])
    : await query(
      `insert into "siteMember" ("siteId", "email", "joinedAt") values ($1, $2, now())
       on conflict ("siteId", "email") do update set "joinedAt" = coalesce("siteMember"."joinedAt", now()) where not "siteMember"."blocked" returning 1`, [site.id, email.toLowerCase()]);
  return rows.length > 0;
}

export async function ownsSites(userId: string) {
  return (await query(`select 1 from "site" s join "oauthClient" c on c."clientId" = s."clientId" where c."userId" = $1 limit 1`, [userId])).length > 0;
}

/**
 * Davet edilmiş adresle başkası önceden hesap açmış olabilir. Adresin sahibi doğrulama bağlantısını
 * kaydın yapılmadığı bir tarayıcıda açarsa o hesaptaki parola ve oturumlar silinir; kişi e-posta
 * koduyla girer ya da "Parolamı unuttum" ile yenisini belirler. Daveti olmayan adreslere dokunmaz.
 */
export async function dropUnprovenLogin(email: string, signedUpHere: string | null) {
  const [user] = await query<{ id: string }>(
    `select u."id" from "user" u where u."email" = $1 and not u."emailVerified"
     and exists (select 1 from "siteMember" m where m."email" = u."email" and m."joinedAt" is null and not m."blocked")`, [email.toLowerCase()]);
  if (!user || user.id === signedUpHere) return;
  await query(`delete from "account" where "userId" = $1`, [user.id]);
  await query(`delete from "session" where "userId" = $1`, [user.id]);
}

/* Görünüm */

/**
 * Giriş, kayıt ya da parola isteği hangi sitenin giriş sayfasından geldi? Yalnızca e-postanın
 * görünümünü seçer, yetki vermez; bu yüzden tarayıcının bildirdiği sayfa adresi yeterlidir.
 */
export async function requestSite(): Promise<Site | null> {
  try {
    const page = URL.parse((await headers()).get("referer") ?? "");
    if (page?.origin !== new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin) return null;
    const clientId = page.searchParams.get("client_id");
    return clientId ? await findSite("clientId", clientId) : null;
  } catch (error) {
    console.error("E-postanın sitesi bulunamadı:", error);
    return null;
  }
}
