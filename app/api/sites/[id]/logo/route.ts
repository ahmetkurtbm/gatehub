import { asAdmin, errorJson } from "@/lib/admin-api";
import { recordAudit } from "@/lib/audit";
import { readLogo, saveLogo } from "@/lib/sites";

type Context = { params: Promise<{ id: string }> };

const MAX_BYTES = 200 * 1024;

/** Tür dosyanın kendisinden anlaşılır. SVG kabul edilmez: içinde kod çalışabilir, e-postada da görünmez. */
function imageType(bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  return null;
}

/** Giriş sayfası, gate ve e-postalar buradan okur; logo gizli değildir. */
export async function GET(_request: Request, { params }: Context) {
  const logo = await readLogo((await params).id);
  if (!logo) return new Response(null, { status: 404 });
  return new Response(logo.bytes, { headers: { "content-type": logo.type, "cache-control": "public, max-age=86400", "content-security-policy": "default-src 'none'" } });
}

export async function PUT(request: Request, { params }: Context) {
  return asAdmin(async (adminId) => {
    const { id } = await params;
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return errorJson("Logo en fazla 200 KB olabilir.", 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > MAX_BYTES) return errorJson("Logo en fazla 200 KB olabilir.", 413);
    const type = imageType(bytes);
    if (!type) return errorJson("Logo PNG ya da JPG olmalı.", 400);
    if (!(await saveLogo(id, { bytes, type }))) return errorJson("Site bulunamadı.", 404);
    await recordAudit({ action: "site.logo.updated", userId: adminId, targetType: "site", targetId: id });
    return Response.json({ ok: true });
  });
}

export async function DELETE(_request: Request, { params }: Context) {
  return asAdmin(async (adminId) => {
    const { id } = await params;
    if (!(await saveLogo(id, null))) return errorJson("Site bulunamadı.", 404);
    await recordAudit({ action: "site.logo.removed", userId: adminId, targetType: "site", targetId: id });
    return Response.json({ ok: true });
  });
}
