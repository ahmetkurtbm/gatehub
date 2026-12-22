import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { DeleteClientButton } from "@/components/delete-client-button";
import { ManageClient } from "@/components/manage-client";
import { OAuthClientForm } from "@/components/oauth-client-form";
import { Badge, Card, Empty, PageHead } from "@/components/ui";
import { auth, isAdminUser } from "@/lib/auth";

export const metadata = { title: "Uygulamalar" };

export default async function DashboardPage() {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/login");
  const clients = (await auth.api.getOAuthClients({ headers: requestHeaders })) ?? [];
  const activeCount = clients.filter((client) => !client.disabled).length;

  return (
    <AppShell current="apps" name={session.user.name} email={session.user.email} isAdmin={isAdminUser(session.user)}>
      <PageHead title="Uygulamalar">Bu hesapla giriş yapılan projelerin bağlantı bilgilerini yönet.</PageHead>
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
