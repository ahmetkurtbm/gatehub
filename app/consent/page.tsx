import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { AuthCard } from "@/components/auth-card";
import { ConsentActions } from "@/components/consent-actions";
import { auth } from "@/lib/auth";
import { query } from "@/lib/db";

const scopeLabels: Record<string, string> = {
  openid: "Kimlik numaranı doğrulama",
  profile: "Adını ve profil fotoğrafını görme",
  email: "E-posta adresini görme",
  offline_access: "Sen çevrimdışıyken oturumu yenileme",
};

export const metadata = { title: "Erişim izni" };

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === "string") query.set(key, value);
    }
    redirect(`/login?${query.toString()}`);
  }

  const clientId = typeof params.client_id === "string" ? params.client_id : "";

  const [client] = await query<{ name: string | null }>(`select "name" from "oauthClient" where "clientId" = $1`, [clientId]);
  const clientName = client?.name ?? "Bilinmeyen uygulama";

  const scope = typeof params.scope === "string" ? params.scope : "openid profile email";
  const scopes = scope.split(" ").filter(Boolean);

  return (
    <AuthCard title={`${clientName} hesabına erişmek istiyor`} description={`${session.user.email} hesabıyla devam ediyorsun.`}>
      <div>
        <p className="mb-3 text-sm font-semibold">Şunlara izin vermiş olursun:</p>
        <ul className="scope-list">
          {scopes.map((item) => (
            <li key={item}><Check size={18} aria-hidden="true" />{scopeLabels[item] ?? item}</li>
          ))}
        </ul>
      </div>
      <ConsentActions scope={scope} />
    </AuthCard>
  );
}
