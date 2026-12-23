import { asAdmin, errorJson } from "@/lib/admin-api";
import { recordAudit } from "@/lib/audit";
import { parseSiteInput } from "@/lib/site-input";
import { deleteSite, setSiteOpen, updateSite } from "@/lib/sites";

type Context = { params: Promise<{ id: string }> };

/** { open } siteyi açar ya da kapatır; diğer her şey ayarların tamamını kaydeder. */
export async function PATCH(request: Request, { params }: Context) {
  return asAdmin(async (adminId) => {
    const { id } = await params;
    const body = await request.json();
    const toggles = typeof body?.open === "boolean";
    const found = toggles ? await setSiteOpen(id, body.open) : await updateSite(id, parseSiteInput(body));
    if (!found) return errorJson("Site bulunamadı.", 404);
    const action = !toggles ? "site.updated" : body.open ? "site.opened" : "site.closed";
    await recordAudit({ action, userId: adminId, targetType: "site", targetId: id });
    return Response.json({ ok: true });
  });
}

export async function DELETE(_request: Request, { params }: Context) {
  return asAdmin(async (adminId) => {
    const { id } = await params;
    if (!(await deleteSite(id))) return errorJson("Site bulunamadı ya da hâlâ açık. Silmek için önce kapat.", 409);
    await recordAudit({ action: "site.deleted", userId: adminId, targetType: "site", targetId: id });
    return Response.json({ ok: true });
  });
}
