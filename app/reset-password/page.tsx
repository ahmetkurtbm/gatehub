import { AuthCard } from "@/components/auth-card";
import { PasswordResetForm } from "@/components/password-request-form";

export const metadata = { title: "Yeni parola" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthCard title="Yeni parola belirle" description="Son 5 parolandan farklı bir parola seç." backToLogin>
      <PasswordResetForm token={token} />
    </AuthCard>
  );
}
