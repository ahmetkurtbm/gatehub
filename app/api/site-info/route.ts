import { backgroundUrl, findSite, logoUrl } from "@/lib/sites";

/**
 * gate'in sorduğu bilgiler: site açık mı, hangi sayfalar girişsiz açılır, adı ve görünümü ne?
 * Hepsi ziyaretçinin zaten gördüğü şeylerdir, bu yüzden giriş istemez. Yanıt Vercel'de 30 saniye
 * saklanır; binlerce ziyaretçi veritabanına tek soru olarak gider.
 */
export async function GET(request: Request) {
  const site = await findSite("clientId", new URL(request.url).searchParams.get("client_id") ?? "");
  const headers = { "cache-control": "public, max-age=0, s-maxage=30" };
  if (!site) return Response.json({ error: "Site yok." }, { status: 404, headers });
  const { name, color, open, publicPaths } = site;
  return Response.json({ name, color, open, publicPaths, logo: logoUrl(site), background: backgroundUrl(site) }, { headers });
}
