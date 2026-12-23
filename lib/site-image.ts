import "server-only";

import { asAdmin, errorJson } from "@/lib/admin-api";
import { recordAudit } from "@/lib/audit";
import { readImage, saveImage, type SiteImage } from "@/lib/sites";

type Context = { params: Promise<{ id: string }> };

/** Tür dosyanın kendisinden anlaşılır. SVG kabul edilmez: içinde kod çalışabilir, e-postada da görünmez. */
function imageType(bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  return null;
}

/** Sitenin logosu ve arka plan resmi aynı kurallarla okunur, yüklenir ve kaldırılır. */
export function siteImageRoute(image: SiteImage, label: string, maxKb: number) {
  const tooBig = () => errorJson(`${label} en fazla ${maxKb} KB olabilir.`, 413);

  return {
    /** Giriş sayfası, gate ve e-postalar buradan okur; resimler gizli değildir. Adres her resimde değiştiği için uzun süre saklanabilir. */
    async GET(_request: Request, { params }: Context) {
      const file = await readImage((await params).id, image);
      if (!file) return new Response(null, { status: 404 });
      return new Response(file.bytes, { headers: { "content-type": file.type, "cache-control": "public, max-age=86400, s-maxage=86400", "content-security-policy": "default-src 'none'" } });
    },

    async PUT(request: Request, { params }: Context) {
      return asAdmin(async (adminId) => {
        const { id } = await params;
        if (Number(request.headers.get("content-length") ?? 0) > maxKb * 1024) return tooBig();
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.length > maxKb * 1024) return tooBig();
        const type = imageType(bytes);
        if (!type) return errorJson(`${label} PNG ya da JPG olmalı.`, 400);
        if (!(await saveImage(id, image, { bytes, type }))) return errorJson("Site bulunamadı.", 404);
        await recordAudit({ action: `site.${image}.updated`, userId: adminId, targetType: "site", targetId: id });
        return Response.json({ ok: true });
      });
    },

    async DELETE(_request: Request, { params }: Context) {
      return asAdmin(async (adminId) => {
        const { id } = await params;
        if (!(await saveImage(id, image, null))) return errorJson("Site bulunamadı.", 404);
        await recordAudit({ action: `site.${image}.removed`, userId: adminId, targetType: "site", targetId: id });
        return Response.json({ ok: true });
      });
    },
  };
}
