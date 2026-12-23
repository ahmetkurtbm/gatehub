import { AuthCard } from "@/components/auth-card";
import { PasswordResetForm } from "@/components/password-request-form";
import { pageSite, sitePageMetadata, type SearchParams } from "@/lib/page-site";

export const generateMetadata = ({ searchParams }: { searchParams: SearchParams }) => sitePageMetadata("Yeni parola", searchParams);

export default async function ResetPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const { token } = await searchParams;
  return (
    <AuthCard title="Yeni parola belirle" description="Son 5 parolandan farklı bir parola seç." site={await pageSite(searchParams)} backToLogin>
      <PasswordResetForm token={typeof token === "string" ? token : undefined} />
    </AuthCard>
  );
}
