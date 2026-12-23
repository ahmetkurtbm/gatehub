import { asAdmin, errorJson } from "@/lib/admin-api";
import { recordAudit } from "@/lib/audit";
import { sendSiteInvite } from "@/lib/email";
import { parseEmail } from "@/lib/site-input";
import { addMember, findSite, removeMember, updateMember, type SiteRole } from "@/lib/sites";

type Context = { params: Promise<{ id: string }> };

const isRole = (value: unknown): value is SiteRole => value === "user" || value === "admin";

/** Kişiyi ekler ve davet e-postası yollar. */
export async function POST(request: Request, { params }: Context) {
  return asAdmin(async (adminId) => {
    const { id } = await params;
    const { email: rawEmail, role } = await request.json();
    const email = parseEmail(rawEmail);
    if (!isRole(role)) return errorJson("Geçersiz istek.", 400);
    const site = await findSite("id", id);
    if (!site) return errorJson("Site bulunamadı.", 404);
    if (!(await addMember(id, email, role))) return errorJson("Bu kişi zaten listede. Yetkisini ya da engelini listeden değiştir.", 409);
    await recordAudit({ action: "site.member.added", userId: adminId, targetType: "site", targetId: id });
    // Kişi eklendi; e-posta gitmese de girebilir.
    try {
      await sendSiteInvite(email, site);
      return Response.json({ ok: true, invited: true });
    } catch (error) {
      console.error("Davet e-postası gönderilemedi:", error);
      return Response.json({ ok: true, invited: false });
    }
  });
}

/** Listedeki kişinin rolünü ve engelini değiştirir. */
export async function PUT(request: Request, { params }: Context) {
  return asAdmin(async (adminId) => {
    const { id } = await params;
    const { email, role, blocked } = await request.json();
    if (!isRole(role) || typeof blocked !== "boolean") return errorJson("Geçersiz istek.", 400);
    if (!(await updateMember(id, parseEmail(email), role, blocked))) return errorJson("Kişi bulunamadı.", 404);
    await recordAudit({ action: `site.member.${blocked ? "blocked" : role}`, userId: adminId, targetType: "site", targetId: id });
    return Response.json({ ok: true });
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return asAdmin(async (adminId) => {
    const { id } = await params;
    const email = parseEmail((await request.json()).email);
    if (!(await removeMember(id, email))) return errorJson("Kişi bulunamadı.", 404);
    await recordAudit({ action: "site.member.removed", userId: adminId, targetType: "site", targetId: id });
    return Response.json({ ok: true });
  });
}
