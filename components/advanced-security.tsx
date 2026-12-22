"use client";

import { FormEvent, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import { Badge, Button, Card, Field, Notice } from "@/components/ui";
import { APP_NAME } from "@/lib/app-name";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

export function AdvancedSecurity({ enabled, hasPassword }: { enabled: boolean; hasPassword: boolean }) {
  const [qr, setQr] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function enable() {
    setBusy(true); setMessage(null);
    const result = await authClient.twoFactor.enable({ password: hasPassword ? password : undefined, issuer: APP_NAME });
    if (result.error) setMessage({ tone: "red", text: authErrorMessage(result.error, "Kurulum başlatılamadı.") });
    else if (result.data) {
      setQr(await QRCode.toDataURL(result.data.totpURI, { width: 220, margin: 1 }));
      setBackupCodes(result.data.backupCodes);
    }
    setBusy(false);
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(null);
    const code = String(new FormData(event.currentTarget).get("code") ?? "");
    const result = await authClient.twoFactor.verifyTotp({ code });
    if (result.error) setMessage({ tone: "red", text: authErrorMessage(result.error, "Kod geçersiz.") });
    else { setMessage({ tone: "green", text: "İki adımlı doğrulama etkinleştirildi." }); setTimeout(() => window.location.reload(), 800); }
    setBusy(false);
  }

  async function disable() {
    if (!confirm("İki adımlı doğrulama kapatılsın mı?")) return;
    setBusy(true);
    const result = await authClient.twoFactor.disable({ password: hasPassword ? password : undefined });
    setMessage(result.error
      ? { tone: "red", text: authErrorMessage(result.error, "Doğrulama kapatılamadı.") }
      : { tone: "green", text: "İki adımlı doğrulama kapatıldı." });
    if (!result.error) setTimeout(() => window.location.reload(), 800);
    setBusy(false);
  }

  async function deleteAccount() {
    if (!confirm("Hesabın, uygulamaların ve tüm oturumların kalıcı olarak silinecek. Emin misin?")) return;
    setBusy(true); setMessage(null);
    const result = await authClient.deleteUser({ password: hasPassword ? password : undefined, callbackURL: "/login" });
    if (result.error) { setMessage({ tone: "red", text: authErrorMessage(result.error, "Hesap silinemedi.") }); setBusy(false); }
    else window.location.href = "/login";
  }

  const locked = busy || (hasPassword && !password);

  return (
    <>
      <Card
        title="İki adımlı doğrulama"
        description="Girişte parolana ek olarak telefonundaki uygulamadan kod istenir."
        action={<Badge tone={enabled ? "green" : "red"}>{enabled ? "Etkin" : "Kapalı"}</Badge>}
      >
        <div className="form">
          {hasPassword && (
            <Field
              label="Mevcut parola"
              type="password"
              autoComplete="current-password"
              hint="Bu bölümdeki işlemler ve hesap silme için gerekir."
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
          {!enabled && !qr && <div><Button variant="primary" disabled={locked} onClick={enable}>Kurulumu başlat</Button></div>}
          {enabled && <div><Button variant="danger" disabled={locked} onClick={disable}>Doğrulamayı kapat</Button></div>}
          {qr && (
            <div className="two-factor">
              <Image src={qr} alt="Doğrulama uygulaması için QR kodu" width={220} height={220} unoptimized />
              <div>
                <h3>QR kodunu tara</h3>
                <p className="mt-1 mb-4 text-sm">Google Authenticator veya benzeri bir uygulamayla tara, çıkan 6 haneli kodu gir.</p>
                <form className="form" onSubmit={verify}>
                  <Field label="Doğrulama kodu" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
                  <Button variant="primary" type="submit" disabled={busy}>Doğrula ve etkinleştir</Button>
                </form>
              </div>
            </div>
          )}
          {backupCodes.length > 0 && (
            <div className="secret">
              <strong>Yedek kodlarını güvenli bir yere kaydet</strong>
              <small>Telefonuna ulaşamazsan bu kodlarla girersin. Her kod bir kez çalışır.</small>
              <div className="backup-codes">{backupCodes.map((code) => <code key={code}>{code}</code>)}</div>
            </div>
          )}
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
        </div>
      </Card>
      <Card
        danger
        title="Hesabı sil"
        description="Profilin, oturumların, izinlerin ve uygulamaların kalıcı olarak silinir."
        action={<Button variant="danger" disabled={locked} onClick={deleteAccount}>Hesabı kalıcı sil</Button>}
      />
    </>
  );
}
