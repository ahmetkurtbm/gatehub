"use client";

import { useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import { PermissionRevoke } from "@/components/permission-revoke";
import { Badge, Button, Card, Empty, Field, Notice } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage, socialErrorMessage } from "@/lib/auth-errors";
import { SOCIAL_NAMES, SOCIAL_PROVIDERS, type SocialProvider } from "@/lib/social";

type DeviceSession = { id: string; token: string; userAgent: string | null; ipAddress: string | null; createdAt: string; current: boolean };
type Permission = { id: string; name: string; scopes: string[]; updatedAt: string };
type Section = "profile" | "password" | "social" | "sessions";
type Message = { section: Section; tone: "green" | "red"; text: string };

type AccountCenterProps = {
  name: string;
  email: string;
  providers: string[];
  enabledSocial: SocialProvider[];
  sessions: DeviceSession[];
  permissions: Permission[];
};

export function AccountCenter({ name, email, providers, enabledSocial, sessions, permissions }: AccountCenterProps) {
  const linkError = socialErrorMessage(useSearchParams().get("error"));
  const [message, setMessage] = useState<Message | null>(linkError ? { section: "social", tone: "red", text: linkError } : null);
  const [busy, setBusy] = useState(false);
  const hasPassword = providers.includes("credential");

  /** Sonuç, işlemin yapıldığı bölümde gösterilir. */
  function show(section: Section, error: string | null, success = "") {
    setMessage(error ? { section, tone: "red", text: error } : { section, tone: "green", text: success });
  }

  function noticeFor(section: Section) {
    return message?.section === section ? <Notice tone={message.tone}>{message.text}</Notice> : null;
  }

  async function updateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newName = String(new FormData(event.currentTarget).get("name") ?? "");
    setBusy(true);
    const result = await authClient.updateUser({ name: newName });
    show("profile", result.error ? authErrorMessage(result.error, "Profil güncellenemedi.") : null, "Profil güncellendi.");
    setBusy(false);
  }

  async function linkSocial(provider: SocialProvider) {
    setBusy(true);
    const result = await authClient.linkSocial({ provider, callbackURL: "/account", errorCallbackURL: "/account" });
    if (result.error) { show("social", authErrorMessage(result.error, `${SOCIAL_NAMES[provider]} bağlanamadı.`)); setBusy(false); }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    const response = await fetch("/api/security/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: String(data.get("currentPassword")), newPassword: String(data.get("newPassword")) }),
    });
    const body = await response.json();
    show("password", response.ok ? null : body.error ?? "Parola değiştirilemedi.", "Parola değiştirildi; diğer oturumlar kapatıldı.");
    setBusy(false);
  }

  async function closeSessions(action: "one" | "others" | "all", token?: string) {
    setBusy(true);
    const response = await fetch("/api/security/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, token }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) show("sessions", body.error ?? "İşlem tamamlanamadı.");
    else if (action === "all") window.location.href = "/login";
    else window.location.reload();
    setBusy(false);
  }

  return (
    <>
      <div className="two-columns">
        <Card title="Profil">
          <form className="form" onSubmit={updateProfile}>
            <Field label="Ad soyad" name="name" autoComplete="name" defaultValue={name} required minLength={2} />
            <Field label="E-posta" value={email} disabled readOnly />
            {noticeFor("profile")}
            <div><Button variant="primary" type="submit" disabled={busy}>Değişiklikleri kaydet</Button></div>
          </form>
        </Card>
        {hasPassword && (
          <Card title="Parola">
            <form className="form" onSubmit={changePassword}>
              <Field label="Mevcut parola" name="currentPassword" type="password" autoComplete="current-password" required />
              <Field
                label="Yeni parola"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                hint="En az 12 karakter, son 5 parolandan farklı."
                required
                minLength={12}
              />
              {noticeFor("password")}
              <div><Button variant="primary" type="submit" disabled={busy}>Parolayı güncelle</Button></div>
            </form>
          </Card>
        )}
      </div>

      <Card title="Giriş yöntemleri">
        {noticeFor("social")}
        <ul className="rows">
          {hasPassword && (
            <li className="row">
              <div className="row-main"><strong>E-posta ve parola</strong><small>{email}</small></div>
              <Badge tone="green">Bağlı</Badge>
            </li>
          )}
          {SOCIAL_PROVIDERS.filter((provider) => enabledSocial.includes(provider) || providers.includes(provider)).map((provider) => {
            const linked = providers.includes(provider);
            return (
              <li className="row" key={provider}>
                <div className="row-main">
                  <strong>{SOCIAL_NAMES[provider]}</strong>
                  <small>{linked ? `${SOCIAL_NAMES[provider]} hesabın bağlı` : "Bağlı değil"}</small>
                </div>
                {linked ? <Badge tone="green">Bağlı</Badge> : <Button disabled={busy} onClick={() => linkSocial(provider)}>Bağla</Button>}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card id="permissions" title="Uygulama izinleri" description="Hesabına erişmesine izin verdiğin projeler">
        {permissions.length === 0 && <Empty title="Paylaşılmış erişim yok">Bir uygulamaya izin verdiğinde burada görünür.</Empty>}
        <ul className="rows">
          {permissions.map((permission) => (
            <li className="row" key={permission.id}>
              <div className="row-main">
                <strong>{permission.name}</strong>
                <small>{scopeNames(permission.scopes).join(", ")} · {new Date(permission.updatedAt).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })}</small>
              </div>
              <PermissionRevoke consentId={permission.id} />
            </li>
          ))}
        </ul>
      </Card>

      <Card
        id="sessions"
        title="Açık oturumlar"
        description="Hesabının açık olduğu cihazlar"
        action={
          <div className="actions">
            <Button disabled={busy} onClick={() => closeSessions("others")}>Diğerlerinden çık</Button>
            <Button variant="danger" disabled={busy} onClick={() => closeSessions("all")}>Tümünden çık</Button>
          </div>
        }
      >
        {noticeFor("sessions")}
        <ul className="rows">
          {sessions.map((session) => (
            <li className="row" key={session.id}>
              <div className="row-main">
                <strong>{deviceName(session.userAgent)}{session.current && <Badge tone="green">Bu cihaz</Badge>}</strong>
                <small>{session.ipAddress || "IP bilinmiyor"} · {new Date(session.createdAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</small>
              </div>
              {!session.current && <Button disabled={busy} onClick={() => closeSessions("one", session.token)}>Oturumu kapat</Button>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function deviceName(agent: string | null) {
  if (!agent) return "Bilinmeyen cihaz";
  // Sıra önemli: Edge ve Chrome kendini Safari olarak da tanıtır.
  const browser = [["Edg/", "Edge"], ["Chrome/", "Chrome"], ["Firefox/", "Firefox"], ["Safari/", "Safari"]].find(([key]) => agent.includes(key))?.[1] ?? "Tarayıcı";
  // iPhone tarayıcısı "like Mac OS X" de yazdığı için önce iPhone aranır.
  const system = [["Windows", "Windows"], ["iPhone", "iPhone"], ["Android", "Android"], ["Mac OS", "macOS"]].find(([key]) => agent.includes(key))?.[1] ?? "Cihaz";
  return `${browser}, ${system}`;
}

function scopeNames(scopes: string[]) {
  const names: Record<string, string> = { openid: "Kimlik", profile: "Profil", email: "E-posta", offline_access: "Oturum yenileme" };
  return scopes.map((scope) => names[scope] ?? scope);
}
