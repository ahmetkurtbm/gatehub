"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LoginCodeForm } from "@/components/login-code-form";
import { SocialIcon } from "@/components/social-icon";
import { Button, Field, Notice } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage, socialErrorMessage } from "@/lib/auth-errors";
import { SOCIAL_NAMES, type SocialProvider } from "@/lib/social";

type DemoAccount = { email: string; password: string };

export function AuthForm({ socialProviders, demo }: { socialProviders: SocialProvider[]; demo?: DemoAccount }) {
  const searchParams = useSearchParams();
  const isOAuthFlow = searchParams.has("client_id");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(() => socialErrorMessage(searchParams.get("error")));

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
    else await finishSignIn(result.data);
    setLoading(false);
  }

  async function finishSignIn(data: unknown) {
    // İki adımlı doğrulama açıksa authClient zaten /two-factor sayfasına yönlendiriyor.
    if (data && typeof data === "object" && "twoFactorRedirect" in data) return;
    if (isOAuthFlow) {
      const handled = await continueOAuthFlow(redirectUrl(data));
      if (!handled) setError("Uygulama bağlantısı için yönlendirme adresi alınamadı.");
    } else window.location.href = "/dashboard";
  }

  async function sendCode() {
    if (!email.includes("@")) {
      setError("Önce geçerli bir e-posta adresi yaz.");
      return;
    }
    setLoading(true); setError(null); setMessage(null);
    const result = await authClient.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" });
    if (result.error) setError(authErrorMessage(result.error, "Kod gönderilemedi."));
    else setCodeSent(true);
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

  async function socialSignIn(provider: SocialProvider) {
    setLoading(true); setError(null);
    const result = await authClient.signIn.social({
      provider,
      callbackURL: isOAuthFlow ? window.location.href : "/dashboard",
      errorCallbackURL: isOAuthFlow ? window.location.href : "/login",
    });
    const nextUrl = redirectUrl(result.data);
    if (isOAuthFlow && nextUrl) window.location.assign(nextUrl);
    if (result.error) { setError(authErrorMessage(result.error, `${SOCIAL_NAMES[provider]} girişi başlatılamadı.`)); setLoading(false); }
  }

  const isLogin = mode === "login";

  if (codeSent) {
    return (
      <>
        {error && <Notice tone="red">{error}</Notice>}
        <LoginCodeForm email={email.trim()} onSignedIn={finishSignIn} onBack={() => { setCodeSent(false); setError(null); }} />
      </>
    );
  }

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
        {isLogin && !demo && <Button full disabled={loading} onClick={sendCode}>Parolasız gir: e-postama kod gönder</Button>}
        {isLogin && <Link className="auth-link" href={isOAuthFlow ? `/forgot-password?client_id=${encodeURIComponent(searchParams.get("client_id") ?? "")}` : "/forgot-password"}>Parolamı unuttum</Link>}
        {!isLogin && !demo && (
          <Button variant="text" disabled={loading || !email} onClick={resendVerification}>Doğrulama e-postasını tekrar gönder</Button>
        )}
      </form>
      {socialProviders.length > 0 && (
        <div className="auth-social">
          {socialProviders.map((provider) => (
            <Button key={provider} full disabled={loading} onClick={() => socialSignIn(provider)}>
              <SocialIcon provider={provider} />{SOCIAL_NAMES[provider]} ile devam et
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
