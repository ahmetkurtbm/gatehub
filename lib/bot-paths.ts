/**
 * Bot kontrolünden geçen kimlik uçları. Tarayıcı (instrumentation-client.ts) ve
 * sunucu (lib/bot-guard.ts) aynı listeyi kullanmalı; yalnızca birinde olan yol hep bot sayılır.
 */
export const BOT_PROTECTED_PATHS = [
  "/sign-up/email",
  "/sign-in/email",
  "/sign-in/email-otp",
  "/email-otp/send-verification-otp",
  "/send-verification-email",
  "/request-password-reset",
];

/** BotID yalnızca Vercel'de çalışır; değer next.config.ts içinde derleme sırasında yazılır. */
export function isBotProtectionEnabled() {
  return process.env.NEXT_PUBLIC_BOT_PROTECTION === "1";
}
