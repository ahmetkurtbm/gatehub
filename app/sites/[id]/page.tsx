import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SiteBackground, SiteDelete, SiteLogo, SiteMembers, SiteSecret, SiteToggle } from "@/components/site-controls";
import { SiteForm } from "@/components/site-form";
import { Badge, Card, PageHead } from "@/components/ui";
import { maskEmail } from "@/lib/account-guard";
import { auth, isAdminUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/db";
import { findSite, listMembers, logoUrl, backgroundUrl } from "@/lib/sites";

export const metadata = { title: "Site" };

export default async function SitePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string | string[] }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isAdminUser(session.user)) notFound();
  const site = await findSite("id", (await params).id);
  if (!site) notFound();
  const { q } = await searchParams;
  const search = typeof q === "string" ? q.trim() : "";
  const members = await listMembers(site.id, search);
  const { id, name, url, color, membership, publicPaths } = site;

  return (
    <AppShell current="sites" name={session.user.name} email={session.user.email} isAdmin>
      <PageHead title={name}><Link className="auth-link" href="/sites">Bütün siteler</Link> · <a className="auth-link" href={url}>{url}</a></PageHead>
      <div className="stack">
        <Card
          title="Durum"
          description={site.open ? "Site ziyaretçilere açık." : "Site kapalı. Ziyaretçiler “site kapalı” yazısını görür, veriler durur."}
          action={<div className="actions"><Badge tone={site.open ? "green" : "red"}>{site.open ? "Açık" : "Kapalı"}</Badge><SiteToggle id={id} name={name} open={site.open} /></div>}
        />
        <div className="apps-layout">
          <Card title="Üyeler" description="Buradaki yetki yalnızca bu sitede geçer. Değişiklik en geç 3 dakikada işler.">
            {/* Demo hesabı herkese açıktır; hesabı olan başka kişilerin e-postası tarayıcıya hiç gitmez. */}
            <SiteMembers id={id} search={search} members={members.map(({ joinedAt, email, ...member }) => {
              const hidden = isDemoMode() && member.name !== null && email !== session.user.email;
              return { ...member, joined: joinedAt !== null, email: hidden ? maskEmail(email) : email, hidden };
            })} />
          </Card>
          <div className="stack">
            <Card title="Ayarlar"><SiteForm key={id} site={{ id, name, url, color, membership, publicPaths }} /></Card>
            <Card title="Logo" description="Giriş sayfasında ve e-postalarda görünür."><SiteLogo id={id} logo={logoUrl(site)} /></Card>
            <Card title="Arka plan resmi" description="Giriş sayfasında kutunun arkasında görünür. Resim yoksa sitenin açık rengi kullanılır."><SiteBackground id={id} background={backgroundUrl(site)} /></Card>
            <Card title="Giriş bağlantısı" description="Sitenin gate projesindeki AUTH_CLIENT_ID değeri.">
              <div className="form"><code>{site.clientId}</code><SiteSecret clientId={site.clientId} /></div>
            </Card>
            <Card title="Siteyi sil" description={site.open ? "Silmek için önce siteyi kapat." : "Üye listesi ve giriş bağlantısı silinir. Kişilerin hesapları kalır."} danger>
              <SiteDelete id={id} name={name} open={site.open} />
            </Card>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
