import { AuthCard } from "@/components/auth-card";
import { PasswordRequestForm } from "@/components/password-request-form";

export const metadata = { title: "Parola sıfırlama" };

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Parolanı sıfırla" description="E-posta adresini yaz, sana sıfırlama bağlantısı gönderelim." backToLogin>
      <PasswordRequestForm />
    </AuthCard>
  );
}
