import { AuthCard } from "@/components/auth-card";
import { TwoFactorChallenge } from "@/components/two-factor-challenge";
import { pageSite, sitePageMetadata, type SearchParams } from "@/lib/page-site";

export const generateMetadata = ({ searchParams }: { searchParams: SearchParams }) => sitePageMetadata("Girişi doğrula", searchParams);

export default async function TwoFactorPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthCard title="Girişi doğrula" description="Doğrulama uygulamandaki kodu gir." site={await pageSite(searchParams)} backToLogin>
      <TwoFactorChallenge />
    </AuthCard>
  );
}
