import "server-only";
import { APIError } from "better-auth/api";
import { checkBotId } from "botid/server";
import { BOT_PROTECTED_PATHS, isBotProtectionEnabled } from "@/lib/bot-paths";

/** Kontrol servisi çalışmazsa kimse dışarıda kalmaz; hız sınırları ve hesap kilidi yine geçerlidir. */
export async function assertNotBot(path: string) {
  if (!isBotProtectionEnabled() || !BOT_PROTECTED_PATHS.includes(path)) return;
  let isBot = false;
  try {
    ({ isBot } = await checkBotId());
  } catch (error) {
    console.error("Bot kontrolü yapılamadı:", error);
  }
  if (isBot) throw new APIError("FORBIDDEN", { message: "İstek otomatik bir programdan gelmiş görünüyor. Sayfayı yenileyip tekrar dene." });
}
