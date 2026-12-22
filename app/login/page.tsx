import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { AuthForm } from "@/components/auth-form";
import { auth, enabledSocialProviders } from "@/lib/auth";
import { DEMO_ACCOUNT, isDemoMode } from "@/lib/db";

export const metadata = { title: "Giriş" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const isOAuthFlow = typeof params.client_id === "string";
  const session = await auth.api.getSession({ headers: await headers() });
  if (session && !isOAuthFlow) redirect("/dashboard");

  return (
    <AuthCard
      title="Hesabına giriş yap"
      description={isOAuthFlow ? "Uygulamaya devam etmek için giriş yap." : "Tek hesapla bütün projelere gir."}
    >
      <AuthForm
        socialProviders={enabledSocialProviders}
        demo={isDemoMode() ? { email: DEMO_ACCOUNT.email, password: DEMO_ACCOUNT.password } : undefined}
      />
    </AuthCard>
  );
}
