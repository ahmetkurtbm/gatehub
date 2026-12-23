import { headers } from "next/headers";
import { APIError } from "better-auth/api";
import { fromAnotherSite } from "@/lib/admin-api";
import { DEMO_BLOCKED_MESSAGE, allowPasswordChangeAttempt, isDemoAccount } from "@/lib/account-guard";
import { auth } from "@/lib/auth";
import { archivePassword, assertPasswordNotReused, verifyCurrentPassword } from "@/lib/password-history";

export async function POST(request: Request) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session || fromAnotherSite(requestHeaders)) return Response.json({ error: "Yetkisiz." }, { status: 401 });
  if (isDemoAccount(session.user.email)) return Response.json({ error: DEMO_BLOCKED_MESSAGE }, { status: 403 });
  if (!(await allowPasswordChangeAttempt(session.user.id))) return Response.json({ error: "Çok fazla deneme yapıldı. Biraz sonra tekrar dene." }, { status: 429 });
  const { currentPassword, newPassword } = await request.json() as { currentPassword?: string; newPassword?: string };
  if (!currentPassword || !newPassword) return Response.json({ error: "Parola alanları gerekli." }, { status: 400 });
  try {
    // The history check only runs once the current password is proven, so it can't be used to probe it.
    await verifyCurrentPassword(session.user.id, currentPassword);
    const previousHash = await assertPasswordNotReused(session.user.id, newPassword);
    await auth.api.changePassword({ headers: requestHeaders, body: { currentPassword, newPassword, revokeOtherSessions: true } });
    await archivePassword(session.user.id, previousHash);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof APIError) return Response.json({ error: error.message }, { status: 400 });
    console.error("Parola değiştirilemedi:", error);
    return Response.json({ error: "Parola değiştirilemedi." }, { status: 500 });
  }
}
