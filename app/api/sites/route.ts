import { headers } from "next/headers";
import { asAdmin, errorJson } from "@/lib/admin-api";
import { recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { query } from "@/lib/db";
import { parseSiteInput } from "@/lib/site-input";
import { callbackUrl, createSite } from "@/lib/sites";

/** Site ekler. clientId verilirse var olan uygulamayı siteye çevirir, verilmezse yeni bağlantı bilgisi üretir. */
export async function POST(request: Request) {
  return asAdmin(async (adminId) => {
    const body = await request.json();
    const input = parseSiteInput(body);
    const existing = typeof body.clientId === "string" && body.clientId ? body.clientId : null;
    if (existing && (await query(`select 1 from "site" where "clientId" = $1`, [existing])).length > 0) return errorJson("Bu uygulama zaten bir siteye bağlı.", 409);

    const created = existing ? null : await auth.api.adminCreateOAuthClient({
      headers: await headers(),
      body: {
        client_name: input.name, redirect_uris: [callbackUrl(input.url)], scope: "openid profile email", type: "web",
        token_endpoint_auth_method: "client_secret_basic", grant_types: ["authorization_code"], response_types: ["code"], require_pkce: true,
      },
    });
    const id = await createSite(existing ?? created!.client_id, input);
    if (!id) return errorJson("Uygulama bulunamadı.", 404);
    await recordAudit({ action: "site.created", userId: adminId, targetType: "site", targetId: id });
    return Response.json({ id, clientId: existing ?? created!.client_id, clientSecret: created?.client_secret ?? null }, { headers: { "cache-control": "no-store" } });
  });
}
