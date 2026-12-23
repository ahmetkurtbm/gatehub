"use client";

import { ChangeEvent, FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { sendJson } from "@/components/send-json";
import { shrinkImage } from "@/components/shrink-image";
import { Badge, Button, Empty, Field, Notice, SelectField } from "@/components/ui";

/** İstek sürerken düğmeleri kilitler, hatayı saklar, bitince sayfayı yeniler. */
function useRequest() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(...request: Parameters<typeof sendJson>) {
    setBusy(true); setError(null);
    const result = await sendJson<T>(...request);
    if (result.error) setError(result.error);
    else router.refresh();
    setBusy(false);
    return result;
  }
  return { busy, error, run };
}

/** Siteyi kapatır ya da açar. Kapalı siteyi kimse göremez, veriler durur. */
export function SiteToggle({ id, name, open }: { id: string; name: string; open: boolean }) {
  const { busy, error, run } = useRequest();
  async function toggle() {
    if (open && !confirm(`${name} kapatılsın mı? Ziyaretçiler “site kapalı” yazısını görür. İstediğin zaman geri açabilirsin.`)) return;
    await run(`/api/sites/${id}`, "PATCH", { open: !open });
  }
  return (
    <>
      <Button variant={open ? "danger" : "primary"} disabled={busy} onClick={toggle}>{busy ? "Bekle…" : open ? "Siteyi kapat" : "Siteyi aç"}</Button>
      {error && <Notice tone="red">{error}</Notice>}
    </>
  );
}

export function SiteDelete({ id, name, open }: { id: string; name: string; open: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useRequest();
  async function remove() {
    if (!confirm(`${name} silinsin mi? Üye listesi ve giriş bağlantısı da silinir. Bu işlem geri alınamaz.`)) return;
    const result = await run(`/api/sites/${id}`, "DELETE");
    if (!result.error) router.push("/sites");
  }
  return (
    <div className="form">
      {error && <Notice tone="red">{error}</Notice>}
      <div><Button variant="danger" disabled={busy || open} onClick={remove}>{busy ? "Siliniyor…" : "Siteyi sil"}</Button></div>
    </div>
  );
}

export function SiteLogo({ id, logo }: { id: string; logo: string | null }) {
  const { busy, error, run } = useRequest();
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (file) await run(`/api/sites/${id}/logo`, "PUT", file);
    input.value = "";
  }
  return (
    <div className="form">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {logo && <div className="actions"><img className="brand-logo" src={logo} alt="Sitenin logosu" /><Button variant="text" disabled={busy} onClick={() => run(`/api/sites/${id}/logo`, "DELETE")}>Logoyu kaldır</Button></div>}
      <Field label={logo ? "Yeni logo seç" : "Logo seç"} type="file" accept="image/png,image/jpeg" disabled={busy} onChange={upload} hint="PNG ya da JPG, en fazla 200 KB." />
      {error && <Notice tone="red">{error}</Notice>}
    </div>
  );
}

export function SiteBackground({ id, background }: { id: string; background: string | null }) {
  const { busy, error, run } = useRequest();
  const [fileError, setFileError] = useState<string | null>(null);
  const url = `/api/sites/${id}/background`;
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setFileError(null);
    const image = await shrinkImage(file);
    if (image) await run(url, "PUT", image);
    else setFileError("Resim açılamadı. PNG ya da JPG seç.");
    input.value = "";
  }
  return (
    <div className="form">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {background && <><img className="background-preview" src={background} alt="Giriş sayfasının arka planı" /><div><Button variant="text" disabled={busy} onClick={() => run(url, "DELETE")}>Resmi kaldır</Button></div></>}
      <Field label={background ? "Yeni resim seç" : "Resim seç"} type="file" accept="image/png,image/jpeg" disabled={busy} onChange={upload} hint="Yatay bir PNG ya da JPG. Büyük resim yüklenirken küçültülür." />
      {(fileError ?? error) && <Notice tone="red">{fileError ?? error}</Notice>}
    </div>
  );
}

/** Siteye ait gizli anahtar kaybolursa yenisini üretir. */
export function SiteSecret({ clientId }: { clientId: string }) {
  const { busy, error, run } = useRequest();
  const [secret, setSecret] = useState<string | null>(null);
  async function renew() {
    if (!confirm("Şimdiki gizli anahtar hemen geçersiz olur ve yenisi gate'e yazılana kadar siteye giriş yapılamaz. Devam edilsin mi?")) return;
    const { data } = await run<{ client_secret: string }>(`/api/oauth-clients/${encodeURIComponent(clientId)}`, "POST");
    if (data) setSecret((data as { client_secret: string }).client_secret);
  }
  return (
    <div className="form">
      {secret && <div className="secret"><small>AUTH_CLIENT_SECRET</small><code>{secret}</code><small>Yalnızca şimdi gösterilir.</small></div>}
      {error && <Notice tone="red">{error}</Notice>}
      <div><Button variant="text" disabled={busy} onClick={renew}>Gizli anahtarı kaybettim, yenisini üret</Button></div>
    </div>
  );
}

type Member = { email: string; name: string | null; role: "user" | "admin"; blocked: boolean; joined: boolean; hidden: boolean };

export function SiteMembers({ id, members, search }: { id: string; members: Member[]; search: string }) {
  const { busy, error, run } = useRequest();
  const [message, setMessage] = useState<string | null>(null);
  const url = `/api/sites/${id}/members`;

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setMessage(null);
    const email = String(data.get("email"));
    const result = await run(url, "POST", { email, role: data.get("role") });
    if (result.error) return;
    const { invited } = result.data as { invited: boolean };
    setMessage(invited ? `${email} eklendi, davet e-postası gitti.` : `${email} eklendi ama davet e-postası gönderilemedi. Siteyi kendin haber ver.`);
    form.reset();
  }

  function remove(member: Member) {
    if (confirm(`${member.email} siteden çıkarılsın mı? Site herkese açıksa yeniden üye olabilir; istemiyorsan engelle.`)) void run(url, "DELETE", { email: member.email });
  }

  return (
    <>
      <form className="member-form" onSubmit={add}>
        <Field label="E-posta" name="email" type="email" placeholder="kisi@ornek.com" required />
        <SelectField label="Yetki" name="role" defaultValue="user">
          <option value="user">Üye</option>
          <option value="admin">Yönetici</option>
        </SelectField>
        <Button variant="primary" type="submit" disabled={busy}>Ekle</Button>
      </form>
      {error && <Notice tone="red">{error}</Notice>}
      {message && <Notice tone="green">{message}</Notice>}
      {(members.length >= 10 || search) && (
        <form className="actions" method="get">
          <Field label="Üyelerde ara" name="q" defaultValue={search} placeholder="Ad ya da e-posta" />
          <Button type="submit">Ara</Button>
        </form>
      )}
      {members.length === 0 && <Empty title={search ? "Sonuç yok" : "Henüz üye yok"}>{search ? "Başka bir ad ya da e-posta dene." : "Siteye giren ya da senin eklediğin kişiler burada görünür."}</Empty>}
      <ul className="rows">
        {members.map((member, index) => (
          <li className="row" key={member.hidden ? index : member.email}>
            <div className="row-main">
              <strong>
                {member.name ?? member.email}
                {member.role === "admin" && <Badge tone="green">Yönetici</Badge>}
                {member.blocked && <Badge tone="red">Engelli</Badge>}
                {!member.joined && !member.blocked && <Badge>Henüz girmedi</Badge>}
              </strong>
              {member.name && <small>{member.email}</small>}
            </div>
            {!member.hidden && !member.blocked && (
              <Button disabled={busy} onClick={() => run(url, "PUT", { email: member.email, role: member.role === "admin" ? "user" : "admin", blocked: false })}>
                {member.role === "admin" ? "Yöneticiliği al" : "Yönetici yap"}
              </Button>
            )}
            {!member.hidden && <Button variant={member.blocked ? "neutral" : "danger"} disabled={busy} onClick={() => run(url, "PUT", { email: member.email, role: member.blocked ? member.role : "user", blocked: !member.blocked })}>
              {member.blocked ? "Engeli kaldır" : "Engelle"}
            </Button>}
            {!member.hidden && <Button variant="text" disabled={busy} onClick={() => remove(member)}>Çıkar</Button>}
          </li>
        ))}
      </ul>
    </>
  );
}
