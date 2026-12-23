/** Site formundan gelen bilgilerin kontrolü. Hata mesajları doğrudan ekranda gösterilir. */
export type SiteInput = { name: string; url: string; color: string | null; membership: "open" | "invite"; publicPaths: string[] };

export class InputError extends Error {}

const MAX_PATHS = 50;
/** gate'in kendi kuralları olan adresler buradan açılamaz. */
const RESERVED = ["/admin", "/api", "/gate", "/gate-static", "/_next"];

export function parseSiteInput(body: unknown): SiteInput {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const membership = input.membership;
  if (membership !== "open" && membership !== "invite") throw new InputError("Üyelik türünü seç.");
  return { name: siteName(input.name), url: siteUrl(input.url), color: siteColor(input.color), membership, publicPaths: publicPaths(input.publicPaths) };
}

/** Ad e-postanın gönderen kısmına da yazılır; orada özel anlamı olan karakterler kabul edilmez. */
function siteName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length < 2 || name.length > 60) throw new InputError("Site adı 2 ile 60 karakter arasında olmalı.");
  if (/[\p{C}<>"\\]/u.test(name)) throw new InputError("Site adında < > \" \\ kullanılamaz.");
  return name;
}

function siteUrl(value: unknown) {
  const url = typeof value === "string" ? URL.parse(value.trim()) : null;
  const isLocal = url?.protocol === "http:" && url.hostname === "localhost";
  if (!url || (url.protocol !== "https:" && !isLocal) || url.username || url.password) throw new InputError("Site adresi https:// ile başlamalı.");
  if (url.pathname !== "/" || url.search || url.hash) throw new InputError("Site adresine yalnızca alan adını yaz, örneğin https://ornek.com");
  return url.origin;
}

function siteColor(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new InputError("Renk #17713f biçiminde olmalı.");
  if (contrastWithWhite(value) < 4.5) throw new InputError("Bu renk çok açık, üstündeki beyaz yazı okunmaz. Daha koyu bir renk seç.");
  return value.toLowerCase();
}

export function contrastWithWhite(hex: string) {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05);
}

function publicPaths(value: unknown) {
  if (!Array.isArray(value)) throw new InputError("Açık sayfalar okunamadı.");
  const paths = [...new Set(value
    .map((item) => String(item).trim().toLowerCase())
    .map((path) => (path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path))
    .filter(Boolean))];
  if (paths.length > MAX_PATHS) throw new InputError(`En fazla ${MAX_PATHS} açık sayfa yazılabilir.`);
  for (const path of paths) {
    if (path === "/*") continue;
    if (!/^\/[\p{L}\p{N}._~/-]*$/u.test(path) || path.includes("//") || path.split("/").some((part) => part === "." || part === "..")) {
      throw new InputError(`“${path}” geçerli bir sayfa adresi değil. Örnek: /hakkimda`);
    }
    if (RESERVED.some((reserved) => path === reserved || path.startsWith(`${reserved}/`))) throw new InputError(`“${path}” herkese açılamaz.`);
  }
  return paths;
}

export function parseEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@<>",;*]+@[^\s@<>",;*]+\.[^\s@<>",;*]+$/.test(email)) throw new InputError("Geçerli bir e-posta adresi yaz.");
  return email;
}
