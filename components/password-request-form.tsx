"use client";

import { FormEvent, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

export function PasswordRequestForm({ clientId }: { clientId?: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true); setError(null); setStatus(null);
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    const result = await authClient.requestPasswordReset({ email, redirectTo: clientId ? `/reset-password?client_id=${encodeURIComponent(clientId)}` : "/reset-password" });
    // Adresin kayıtlı olup olmadığı bilerek söylenmez; hata yalnızca sınır ve bot kontrolünden gelir.
    if (result.error) setError(authErrorMessage(result.error, "Bağlantı gönderilemedi. Tekrar dene."));
    else setStatus("Bu adres kayıtlıysa sıfırlama bağlantısını gönderdik.");
    setLoading(false);
  }

  return (
    <form className="form" onSubmit={submit}>
      <Field label="E-posta" name="email" type="email" autoComplete="email" required />
      {error && <Notice tone="red">{error}</Notice>}
      {status && <Notice tone="green">{status}</Notice>}
      <Button variant="primary" full type="submit" disabled={loading}>
        {loading ? "Gönderiliyor…" : "Sıfırlama bağlantısı gönder"}
      </Button>
    </form>
  );
}

export function PasswordResetForm({ token }: { token?: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!token) return setError("Sıfırlama bağlantısı geçersiz veya eksik. Yeni bir bağlantı iste.");
    const newPassword = String(new FormData(event.currentTarget).get("password") ?? "");
    const result = await authClient.resetPassword({ newPassword, token });
    if (result.error) setError(authErrorMessage(result.error, "Parola sıfırlanamadı."));
    else setStatus("Parolan güncellendi. Artık giriş yapabilirsin.");
  }

  return (
    <form className="form" onSubmit={submit}>
      <Field
        label="Yeni parola"
        name="password"
        type="password"
        autoComplete="new-password"
        hint="En az 12 karakter; büyük harf, küçük harf ve rakam."
        required
        minLength={12}
        maxLength={128}
      />
      {error && <Notice tone="red">{error}</Notice>}
      {status && <Notice tone="green">{status}</Notice>}
      <Button variant="primary" full type="submit">Parolayı güncelle</Button>
    </form>
  );
}
