"use client";

import { FormEvent, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

export function TwoFactorChallenge() {
  const [backup, setBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    const code = String(data.get("code") ?? "");
    const trustDevice = data.get("trustDevice") === "on";
    const result = backup
      ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice })
      : await authClient.twoFactor.verifyTotp({ code, trustDevice });
    if (result.error) {
      setError(authErrorMessage(result.error, "Kod doğrulanamadı."));
      setBusy(false);
      return;
    }
    // Bir siteye girerken yanıt o siteye dönüş adresini taşır.
    const next = result.data && "url" in result.data && typeof result.data.url === "string" ? result.data.url : "/dashboard";
    window.location.assign(next);
  }

  return (
    <form className="form" onSubmit={submit}>
      <Field
        label={backup ? "Yedek kod" : "6 haneli doğrulama kodu"}
        name="code"
        inputMode={backup ? "text" : "numeric"}
        autoComplete="one-time-code"
        required
      />
      <label className="check"><input name="trustDevice" type="checkbox" />Bu cihaza 30 gün güven</label>
      {error && <Notice tone="red">{error}</Notice>}
      <Button variant="primary" full type="submit" disabled={busy}>{busy ? "Doğrulanıyor…" : "Devam et"}</Button>
      <Button variant="text" onClick={() => setBackup((value) => !value)}>
        {backup ? "Uygulama kodu kullan" : "Yedek kod kullan"}
      </Button>
    </form>
  );
}
