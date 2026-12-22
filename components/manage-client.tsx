"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Notice } from "@/components/ui";

export function ManageClient({ clientId, name, callbackUrl }: { clientId: string; name: string; callbackUrl: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const endpoint = `/api/oauth-clients/${encodeURIComponent(clientId)}`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    const response = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: data.get("name"), redirectUri: data.get("redirectUri") }),
    });
    if (!response.ok) setError("Uygulama güncellenemedi.");
    else {
      setOpen(false);
      router.refresh();
    }
    setBusy(false);
  }

  async function rotate() {
    if (!confirm("Mevcut gizli anahtar hemen geçersiz olacak. Devam edilsin mi?")) return;
    setBusy(true);
    setError(null);
    const response = await fetch(endpoint, { method: "POST" });
    const body = await response.json();
    if (!response.ok) setError(body.error ?? "Gizli anahtar yenilenemedi.");
    else setSecret(body.client_secret);
    setBusy(false);
  }

  return (
    <>
      <Button aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? "Kapat" : "Düzenle"}</Button>
      {open && (
        <div className="client-editor">
          <form className="form" onSubmit={save}>
            <Field label="Uygulama adı" name="name" defaultValue={name} required />
            <Field label="Dönüş adresi (callback URL)" name="redirectUri" type="url" defaultValue={callbackUrl} required />
            {secret && (
              <div className="secret">
                <strong>Yeni gizli anahtar</strong>
                <code>{secret}</code>
                <small>Tekrar gösterilmez. Bağlı projendeki eski anahtarı bununla değiştir.</small>
              </div>
            )}
            {error && <Notice tone="red">{error}</Notice>}
            <div className="actions">
              <Button variant="primary" type="submit" disabled={busy}>Değişiklikleri kaydet</Button>
              <Button disabled={busy} onClick={rotate}>Gizli anahtarı yenile</Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
