import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { DeleteClientButton } from "@/components/delete-client-button";
import { ManageClient } from "@/components/manage-client";
import { OAuthClientForm } from "@/components/oauth-client-form";
import { Badge, Card, Empty, PageHead } from "@/components/ui";
import { auth, isAdminUser } from "@/lib/auth";
import { listSites } from "@/lib/sites";

export const metadata = { title: "Uygulamalar" };

export default async function DashboardPage() {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/login");
  if (!isAdminUser(session.user)) redirect("/account");
  const [allClients, sites] = await Promise.all([auth.api.getOAuthClients({ headers: requestHeaders }), listSites()]);
  // Sitelerin bağlantısı Siteler sayfasından yönetilir.
  const siteClients = new Set(sites.map((site) => site.clientId));
  const clients = (allClients ?? []).filter((client) => !siteClients.has(client.client_id));
  const activeCount = clients.filter((client) => !client.disabled).length;

  return (
    <AppShell current="apps" name={session.user.name} email={session.user.email} isAdmin>
      <PageHead title="Uygulamalar">Site olmayan projelerin (monitor gibi) giriş bağlantıları.</PageHead>
      <div className="apps-layout">
        <Card title="Bağlı uygulamalar" description={`${clients.length} uygulama, ${activeCount} aktif`}>
          {clients.length === 0 && <Empty title="Henüz uygulama yok">“Yeni uygulama” formundan ilkini ekleyebilirsin.</Empty>}
          <ul className="rows">
            {clients.map((client) => {
              const name = client.client_name ?? "İsimsiz uygulama";
              const callbackUrl = client.redirect_uris?.[0] ?? "";
              return (
                <li className="row" key={client.client_id}>
                  <div className="row-main">
                    <strong>
                      {name}
                      <Badge tone={client.disabled ? "red" : "green"}>{client.disabled ? "Devre dışı" : "Aktif"}</Badge>
                    </strong>
                    <small>{callbackUrl || "Dönüş adresi tanımlanmamış"}</small>
                    <small><code>{client.client_id}</code></small>
                  </div>
                  <DeleteClientButton clientId={client.client_id} clientName={name} />
                  <ManageClient clientId={client.client_id} name={name} callbackUrl={callbackUrl} />
                </li>
              );
            })}
          </ul>
        </Card>
        <OAuthClientForm />
      </div>
    </AppShell>
  );
}
