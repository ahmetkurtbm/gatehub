import { headers } from "next/headers";
import type { NextRequest } from "next/server";
import { fromAnotherSite } from "@/lib/admin-api";
import { auth, isAdminUser } from "@/lib/auth";
import { log } from "@/lib/otel-logs";
import { query } from "@/lib/db";
import { findSite } from "@/lib/sites";

async function findClient(clientId: string) {
  const [client] = await query<{ userId: string | null }>(`select "userId" from "oauthClient" where "clientId" = $1`, [clientId]);
  return client;
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: clientId } = await params;

  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });

  if (!session || !isAdminUser(session.user) || fromAnotherSite(requestHeaders)) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const client = await findClient(clientId);

    if (!client || client.userId !== session.user.id) {
      return new Response("Not found", { status: 404 });
    }

    if (await findSite("clientId", clientId)) return new Response("Site bağlı", { status: 409 });

    await query(`delete from "oauthClient" where "clientId" = $1`, [clientId]);

    log.info("OAuth istemcisi silindi", { clientId, userId: session.user.id });
    return new Response(null, { status: 204 });
  } catch (error) {
    log.error("OAuth istemcisi silinemedi", {
      clientId,
      reason: error instanceof Error ? error.message : String(error),
    });
    return new Response("Internal server error", { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: clientId } = await params;
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session || !isAdminUser(session.user) || fromAnotherSite(requestHeaders)) return Response.json({ error: "Yetkisiz." }, { status: 403 });
  const client = await findClient(clientId);
  if (!client || client.userId !== session.user.id) return Response.json({ error: "Bulunamadı." }, { status: 404 });
  if (await findSite("clientId", clientId)) return Response.json({ error: "Bu bağlantı Siteler sayfasından düzenlenir." }, { status: 409 });
  const { name, redirectUri } = await request.json() as { name?: string; redirectUri?: string };
  if (!name?.trim() || !redirectUri?.trim()) return Response.json({ error: "Ad ve callback URL gerekli." }, { status: 400 });
  try { new URL(redirectUri); } catch { return Response.json({ error: "Callback URL geçersiz." }, { status: 400 }); }
  await query(`update "oauthClient" set "name" = $2, "redirectUris" = $3, "updatedAt" = now() where "clientId" = $1`, [clientId, name.trim(), JSON.stringify([redirectUri.trim()])]);
  return Response.json({ ok: true });
}

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: clientId } = await params;
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session || !isAdminUser(session.user) || fromAnotherSite(requestHeaders)) return Response.json({ error: "Yetkisiz." }, { status: 403 });
  const client = await findClient(clientId);
  if (!client || client.userId !== session.user.id) return Response.json({ error: "Bulunamadı." }, { status: 404 });
  try {
    const updated = await auth.api.rotateClientSecret({ headers: requestHeaders, body: { client_id: clientId } });
    return Response.json({ client_secret: updated.client_secret });
  } catch (error) {
    log.error("Client secret yenilenemedi", {
      clientId,
      reason: error instanceof Error ? error.message : String(error),
    });
    return Response.json({ error: "Secret yenilenemedi." }, { status: 400 });
  }
}
