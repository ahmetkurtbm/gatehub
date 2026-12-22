import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AccountCenter } from "@/components/account-center";
import { AdvancedSecurity } from "@/components/advanced-security";
import { AppShell } from "@/components/app-shell";
import { PageHead } from "@/components/ui";
import { auth, enabledSocialProviders, isAdminUser } from "@/lib/auth";
import { parseList, query } from "@/lib/db";

export const metadata = { title: "Hesap ve güvenlik" };

export default async function AccountPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const [accounts, sessions, consents] = await Promise.all([
    query<{ id: string; providerId: string; createdAt: Date }>(`select "id", "providerId", "createdAt" from "account" where "userId" = $1`, [session.user.id]),
    query<{ id: string; token: string; userAgent: string | null; ipAddress: string | null; createdAt: Date; expiresAt: Date }>(
      `select "id", "token", "userAgent", "ipAddress", "createdAt", "expiresAt" from "session" where "userId" = $1 order by "updatedAt" desc`, [session.user.id]),
    query<{ id: string; clientId: string; clientName: string | null; scopes: string; updatedAt: Date }>(
      `select c."id", c."clientId", o."name" as "clientName", c."scopes", c."updatedAt" from "oauthConsent" c left join "oauthClient" o on o."clientId" = c."clientId" where c."userId" = $1 order by c."updatedAt" desc`, [session.user.id]),
  ]);
  const hasPassword = accounts.some((account) => account.providerId === "credential");

  return (
    <AppShell current="account" name={session.user.name} email={session.user.email} isAdmin={isAdminUser(session.user)}>
      <PageHead title="Hesap ve güvenlik">Profilini, giriş yöntemlerini, uygulama izinlerini ve açık oturumlarını yönet.</PageHead>
      <div className="stack">
        <AccountCenter
          name={session.user.name}
          email={session.user.email}
          providers={accounts.map((account) => account.providerId)}
          enabledSocial={enabledSocialProviders}
          sessions={sessions.map((item) => ({
            id: item.id,
            token: item.token,
            userAgent: item.userAgent,
            ipAddress: item.ipAddress,
            createdAt: item.createdAt.toISOString(),
            current: item.token === session.session.token,
          }))}
          permissions={consents.map((consent) => ({
            id: consent.id,
            name: consent.clientName ?? consent.clientId,
            scopes: parseList(consent.scopes),
            updatedAt: consent.updatedAt.toISOString(),
          }))}
        />
        <AdvancedSecurity enabled={Boolean(session.user.twoFactorEnabled)} hasPassword={hasPassword} />
      </div>
    </AppShell>
  );
}
