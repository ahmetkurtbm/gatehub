import { initBotId } from "botid/client/core";
import { BOT_PROTECTED_PATHS, isBotProtectionEnabled } from "@/lib/bot-paths";

if (isBotProtectionEnabled()) {
  initBotId({ protect: BOT_PROTECTED_PATHS.map((path) => ({ path: `/api/auth${path}`, method: "POST" })) });
}
