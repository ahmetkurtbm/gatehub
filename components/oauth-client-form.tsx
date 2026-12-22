"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Notice } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

type CreatedClient = { client_id: string; client_secret?: string | null };

export function OAuthClientForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [redirectUri, setRedirectUri] = useState("");
  const [created, setCreated] = useState<CreatedClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setCreated(null);
    setError(null);
    const result = await authClient.oauth2.createClient({
      client_name: name,
      redirect_uris: [redirectUri],
      scope: "openid profile email offline_access",
      token_endpoint_auth_method: "client_secret_basic",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      type: "web",
    });
    if (result.error) setError(authErrorMessage(result.error, "Uygulama kaydedilemedi."));
    else {
      setCreated(result.data);
      setName("");
      setRedirectUri("");
      router.refresh();
    }
    setLoading(false);
  }

  return (
    <Card title="Yeni uygulama" description="Bu hesapla giriş yapacak bir proje ekle.">
      <form className="form" onSubmit={submit}>
        <Field label="Uygulama adı" value={name} onChange={(event) => setName(event.target.value)} placeholder="Örn. web" required />
        <Field
          label="Dönüş adresi (callback URL)"
          type="url"
          value={redirectUri}
          onChange={(event) => setRedirectUri(event.target.value)}
          placeholder="https://…"
          hint="Giriş tamamlanınca kullanıcı bu adrese döner."
          required
        />
        {error && <Notice tone="red">{error}</Notice>}
        <Button variant="primary" full type="submit" disabled={loading}>{loading ? "Oluşturuluyor…" : "Uygulama oluştur"}</Button>
        {created && (
          <div className="secret">
            <strong>Bağlantı bilgileri</strong>
            <small>Client ID</small>
            <code>{created.client_id}</code>
            <small>Client secret (gizli anahtar)</small>
            <code>{created.client_secret ?? "Bu uygulama için yok"}</code>
            <small>Gizli anahtar yalnızca şimdi gösterilir, güvenli bir yere kaydet.</small>
          </div>
        )}
      </form>
    </Card>
  );
}
