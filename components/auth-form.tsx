"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, Notice } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

type DemoAccount = { email: string; password: string };

export function AuthForm({ googleEnabled, demo }: { googleEnabled: boolean; demo?: DemoAccount }) {
  const searchParams = useSearchParams();
  const isOAuthFlow = searchParams.has("client_id");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function redirectUrl(data: unknown) {
    if (data && typeof data === "object" && "url" in data && typeof data.url === "string") {
      return data.url;
    }
    return undefined;
  }

  async function continueOAuthFlow(possibleUrl?: string) {
    if (possibleUrl) {
      window.location.assign(possibleUrl);
      return true;
    }

    const result = await authClient.oauth2.continue({ selected: true });
    if (result.data?.url) {
      window.location.assign(result.data.url);
      return true;
    }

    if (result.error) {
      setError(authErrorMessage(result.error, "Uygulama bağlantısı tamamlanamadı."));
      return true;
    }

    return false;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await authenticate(mode, String(data.get("email") ?? "").trim(), String(data.get("password") ?? ""), String(data.get("name") ?? "").trim());
  }

  async function authenticate(action: "login" | "register", submittedEmail: string, password: string, name = "") {
    setLoading(true); setError(null); setMessage(null);
    const result = action === "register"
      ? await authClient.signUp.email({ name, email: submittedEmail, password, callbackURL: isOAuthFlow ? window.location.href : "/dashboard" })
      : await authClient.signIn.email({ email: submittedEmail, password, callbackURL: isOAuthFlow ? window.location.href : "/dashboard" });

    // In the demo there is no e-mail verification, so a new account is signed in right away.
    if (result.error) setError(authErrorMessage(result.error, "İşlem tamamlanamadı."));
    else if (action === "register" && !demo) setMessage("Doğrulama bağlantısını e-posta adresine gönderdik.");
    else if (isOAuthFlow) {
      const handled = await continueOAuthFlow(redirectUrl(result.data));
      if (!handled) setError("Uygulama bağlantısı için yönlendirme adresi alınamadı.");
    } else window.location.href = "/dashboard";
    setLoading(false);
  }

  async function resendVerification() {
    if (!email.includes("@")) {
      setError("Önce geçerli bir e-posta adresi yaz.");
      return;
    }
    setLoading(true); setError(null); setMessage(null);
    const result = await authClient.sendVerificationEmail({ email: email.trim(), callbackURL: "/dashboard" });
    if (result.error) setError(authErrorMessage(result.error, "Doğrulama e-postası gönderilemedi."));
    else setMessage("Yeni doğrulama bağlantısını e-posta adresine gönderdik.");
    setLoading(false);
  }

  async function googleSignIn() {
    setLoading(true); setError(null);
    const result = await authClient.signIn.social({ provider: "google", callbackURL: isOAuthFlow ? window.location.href : "/dashboard" });
    const nextUrl = redirectUrl(result.data);
    if (isOAuthFlow && nextUrl) window.location.assign(nextUrl);
    if (result.error) { setError(authErrorMessage(result.error, "Google girişi başlatılamadı.")); setLoading(false); }
  }

  const isLogin = mode === "login";

  return (
    <>
      {demo && (
        <div className="demo-box">
          <p><strong>Demo sürümü.</strong> Veriler geçicidir; e-posta doğrulaması kapalıdır.</p>
          <Button full disabled={loading} onClick={() => authenticate("login", demo.email, demo.password)}>Demo hesabıyla gir</Button>
        </div>
      )}
      <div className="segmented" role="group" aria-label="Giriş veya kayıt">
        <button type="button" aria-pressed={isLogin} onClick={() => setMode("login")}>Giriş yap</button>
        <button type="button" aria-pressed={!isLogin} onClick={() => setMode("register")}>Kayıt ol</button>
      </div>
      <form className="form" onSubmit={submit}>
        {!isLogin && <Field label="Ad soyad" name="name" autoComplete="name" required minLength={2} />}
        <Field label="E-posta" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <Field
          label="Parola"
          name="password"
          type="password"
          autoComplete={isLogin ? "current-password" : "new-password"}
          hint={isLogin ? undefined : "En az 12 karakter; büyük harf, küçük harf ve rakam."}
          required
          minLength={12}
          maxLength={128}
        />
        {error && <Notice tone="red">{error}</Notice>}
        {message && <Notice tone="green">{message}</Notice>}
        <Button variant="primary" full type="submit" disabled={loading}>
          {loading ? "Lütfen bekle…" : isLogin ? "Giriş yap" : "Hesap oluştur"}
        </Button>
        {isLogin && <Link className="auth-link" href="/forgot-password">Parolamı unuttum</Link>}
        {!isLogin && !demo && (
          <Button variant="text" disabled={loading || !email} onClick={resendVerification}>Doğrulama e-postasını tekrar gönder</Button>
        )}
      </form>
      {googleEnabled && <Button full disabled={loading} onClick={googleSignIn}><GoogleIcon />Google ile devam et</Button>}
    </>
  );
}

function GoogleIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.4-.18-2.06H12v3.9h5.38a4.6 4.6 0 0 1-2 3.02v2.53h3.24c1.9-1.75 2.98-4.33 2.98-7.39Z"/><path fill="#34A853" d="M12 22c2.7 0 4.98-.9 6.63-2.38l-3.25-2.53c-.9.6-2.05.96-3.38.96-2.61 0-4.82-1.76-5.61-4.13H3.04v2.61A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.39 13.92A6 6 0 0 1 6.07 12c0-.67.12-1.32.32-1.92V7.47H3.04A10 10 0 0 0 2 12c0 1.61.38 3.14 1.04 4.53l3.35-2.61Z"/><path fill="#EA4335" d="M12 5.95c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.64 9.64 0 0 0 12 2a10 10 0 0 0-8.96 5.47l3.35 2.61C7.18 7.71 9.39 5.95 12 5.95Z"/></svg>;
}
