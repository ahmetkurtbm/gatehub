import { asAdmin, errorJson } from "@/lib/admin-api";
import { recordAudit } from "@/lib/audit";
import { query } from "@/lib/db";

export const POST = (request: Request) => asAdmin(async (adminId) => {
  const { kind, id, disabled } = await request.json() as { kind?: "user" | "app"; id?: string; disabled?: boolean };
  if (!id || typeof disabled !== "boolean") return errorJson("Geçersiz istek.", 400);
  if (kind === "user") {
    if (id === adminId) return errorJson("Kendini engelleyemezsin.", 400);
    await query(`update "user" set "banned" = $2, "banReason" = $3, "banExpires" = null, "updatedAt" = now() where "id" = $1`, [id, disabled, disabled ? "Admin tarafından engellendi" : null]);
    if (disabled) await query(`delete from "session" where "userId" = $1`, [id]);
  } else if (kind === "app") await query(`update "oauthClient" set "disabled" = $2, "updatedAt" = now() where "clientId" = $1`, [id, disabled]);
  else return errorJson("Geçersiz tür.", 400);
  await recordAudit({ action: `admin.${kind}.${disabled ? "disabled" : "enabled"}`, userId: adminId, targetType: kind, targetId: id });
  return Response.json({ ok: true });
});
