import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SiteAvatar } from "@/components/site-avatar";
import { SiteForm } from "@/components/site-form";
import { Badge, Card, Empty, PageHead } from "@/components/ui";
import { auth, isAdminUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { listSites } from "@/lib/sites";

export const metadata = { title: "Siteler" };

export default async function SitesPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isAdminUser(session.user)) notFound();

  const [sites, apps] = await Promise.all([
    listSites(),
    query<{ clientId: string; name: string }>(
      `select c."clientId", coalesce(c."name", c."clientId") as "name" from "oauthClient" c left join "site" s on s."clientId" = c."clientId"
       where s."id" is null and c."userId" = $1 order by c."createdAt"`, [session.user.id]),
  ]);

  return (
    <AppShell current="sites" name={session.user.name} email={session.user.email} isAdmin>
      <PageHead title="Siteler">Yaptığın bütün siteler. Görünümünü, kimin girebileceğini ve açık olup olmadığını buradan yönet.</PageHead>
      <div className="apps-layout">
        <Card title="Bütün siteler" description={`${sites.length} site, ${sites.filter((site) => site.open).length} açık`}>
          {sites.length === 0 && <Empty title="Henüz site yok">“Yeni site” formundan ilkini ekle.</Empty>}
          <ul className="rows">
            {sites.map((site) => (
              <li className="row" key={site.id}>
                <SiteAvatar site={site} />
                <div className="row-main">
                  <strong>{site.name}<Badge tone={site.open ? "green" : "red"}>{site.open ? "Açık" : "Kapalı"}</Badge></strong>
                  <small>{site.url}</small>
                  <small>{site.memberCount} üye · {site.membership === "open" ? "Herkes üye olabilir" : "Yalnızca davetliler"}</small>
                </div>
                <Link className="btn btn-neutral" href={`/sites/${site.id}`}>Yönet</Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Yeni site"><SiteForm apps={apps} /></Card>
      </div>
    </AppShell>
  );
}
