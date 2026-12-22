import "server-only";
import { createHash } from "node:crypto";
import { APIError } from "better-auth/api";

/**
 * Parolayı Have I Been Pwned'ın sızmış parola listesinde arar. Parola dışarı gitmez:
 * servise SHA-1 özetinin yalnızca ilk 5 karakteri gönderilir, eşleşme burada aranır.
 * Servis yanıt vermezse kullanıcı engellenmez.
 */
export async function assertPasswordNotCompromised(password: string) {
  const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
  let list: string;
  try {
    const response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    list = await response.text();
  } catch (error) {
    console.error("Sızmış parola kontrolü yapılamadı:", error);
    return;
  }
  // Sayısı 0 olan satırlar servisin eklediği dolgudur.
  const leaked = list.split("\n").some((line) => {
    const [suffix, count] = line.trim().split(":");
    return suffix === hash.slice(5) && Number(count) > 0;
  });
  if (leaked) throw new APIError("BAD_REQUEST", { message: "Bu parola başka sitelerden sızmış parolalar listesinde. Başka bir parola seç." });
}
