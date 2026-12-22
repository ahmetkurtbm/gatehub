import { AuthCard } from "@/components/auth-card";
import { TwoFactorChallenge } from "@/components/two-factor-challenge";

export const metadata = { title: "Girişi doğrula" };

export default function TwoFactorPage() {
  return (
    <AuthCard title="Girişi doğrula" description="Doğrulama uygulamandaki kodu gir." backToLogin>
      <TwoFactorChallenge />
    </AuthCard>
  );
}
