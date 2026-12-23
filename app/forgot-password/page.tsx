import { AuthCard } from "@/components/auth-card";
import { PasswordRequestForm } from "@/components/password-request-form";
import { pageSite, sitePageMetadata, type SearchParams } from "@/lib/page-site";

export const generateMetadata = ({ searchParams }: { searchParams: SearchParams }) => sitePageMetadata("Parola sıfırlama", searchParams);

export default async function ForgotPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const site = await pageSite(searchParams);
  return (
    <AuthCard title="Parolanı sıfırla" description="E-posta adresini yaz, sana sıfırlama bağlantısı gönderelim." site={site} backToLogin>
      <PasswordRequestForm clientId={site?.clientId} />
    </AuthCard>
  );
}
