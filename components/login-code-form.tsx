"use client";

import { FormEvent, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

type Props = {
  email: string;
  /** Giriş başarılı olunca yönlendirmeyi giriş formu yapar. */
  onSignedIn: (data: unknown) => Promise<void>;
  onBack: () => void;
};

export function LoginCodeForm({ email, onSignedIn, onBack }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const otp = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    setBusy(true); setError(null); setMessage(null);
    const result = await authClient.signIn.emailOtp({ email, otp });
    if (result.error) setError(authErrorMessage(result.error, "Kod doğrulanamadı."));
    else await onSignedIn(result.data);
    setBusy(false);
  }

  async function resend() {
    setBusy(true); setError(null); setMessage(null);
    const result = await authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
    if (result.error) setError(authErrorMessage(result.error, "Kod gönderilemedi."));
    else setMessage("Yeni kod istendi. Önceki kod artık geçmez.");
    setBusy(false);
  }

  return (
    <form className="form" onSubmit={submit}>
      <p><strong>{email}</strong> adresiyle bir hesap varsa 6 haneli kodu gönderdik. Kod 10 dakika geçerli.</p>
      <Field label="Giriş kodu" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\s*[0-9]{6}\s*" title="6 haneli kod" autoFocus required />
      {error && <Notice tone="red">{error}</Notice>}
      {message && <Notice tone="green">{message}</Notice>}
      <Button variant="primary" full type="submit" disabled={busy}>{busy ? "Lütfen bekle…" : "Giriş yap"}</Button>
      <Button variant="text" disabled={busy} onClick={resend}>Kodu tekrar gönder</Button>
      <Button variant="text" disabled={busy} onClick={onBack}>Geri dön</Button>
    </form>
  );
}
