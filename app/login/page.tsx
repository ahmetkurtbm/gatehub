import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { AuthForm } from "@/components/auth-form";
import { auth, enabledSocialProviders } from "@/lib/auth";
import { DEMO_ACCOUNT, isDemoMode } from "@/lib/db";
import { pageSite, sitePageMetadata, type SearchParams } from "@/lib/page-site";

export const generateMetadata = ({ searchParams }: { searchParams: SearchParams }) => sitePageMetadata("Giriş", searchParams);

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const isOAuthFlow = typeof params.client_id === "string";
  const session = await auth.api.getSession({ headers: await headers() });
  if (session && !isOAuthFlow) redirect("/dashboard");

  const site = await pageSite(searchParams);
  if (site && !site.open) return <AuthCard title="Site şu an kapalı" description={`${site.name} geçici olarak kapalı. Daha sonra yeniden dene.`} site={site} />;

  return (
    <AuthCard
      title="Hesabına giriş yap"
      description={site ? `${site.name} sitesine devam etmek için giriş yap.` : isOAuthFlow ? "Uygulamaya devam etmek için giriş yap." : "Tek hesapla bütün projelere gir."}
      site={site}
    >
      <AuthForm
        socialProviders={enabledSocialProviders}
        demo={isDemoMode() ? { email: DEMO_ACCOUNT.email, password: DEMO_ACCOUNT.password } : undefined}
      />
    </AuthCard>
  );
}
