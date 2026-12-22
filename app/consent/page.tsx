import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { AuthCard } from "@/components/auth-card";
import { ConsentActions } from "@/components/consent-actions";
import { auth } from "@/lib/auth";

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

  const clientId = typeof params.client_id === "string" ? params.client_id : "Bilinmeyen uygulama";

  let clientName = clientId;
  try {
    const requestHeaders = await headers();
    const clients = await auth.api.getOAuthClients({ headers: requestHeaders });
    const client = clients?.find((c) => c.client_id === clientId);
    const displayName =
      client?.client_name ??
      (client as { clientName?: string } | undefined)?.clientName ??
      client?.client_uri ??
      (client as { clientUri?: string } | undefined)?.clientUri;

    if (displayName) {
      try {
        clientName = new URL(displayName).hostname;
      } catch {
        clientName = displayName;
      }
    }
  } catch {
    // Fallback to client_id if we can't get client details
  }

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
