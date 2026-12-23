"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { sendJson } from "@/components/send-json";
import { Button, Field, Notice, SelectField, TextAreaField } from "@/components/ui";

type Values = { name: string; url: string; color: string | null; membership: "open" | "invite"; publicPaths: string[] };
type Created = { id: string; clientId: string; clientSecret: string | null };
type SiteFormProps = {
  /** Verilirse o siteyi düzenler, verilmezse yeni site ekler. */
  site?: Values & { id: string };
  /** Yeni site eklerken bağlanabilecek var olan uygulamalar. */
  apps?: { clientId: string; name: string }[];
};

export function SiteForm({ site, apps = [] }: SiteFormProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError(null); setSaved(false); setCreated(null);
    const body = {
      name: data.get("name"),
      url: data.get("url"),
      color: data.get("color"),
      membership: data.get("membership"),
      publicPaths: String(data.get("publicPaths") ?? "").split("\n"),
      clientId: data.get("clientId") ?? undefined,
    };
    const result = await sendJson<Created>(site ? `/api/sites/${site.id}` : "/api/sites", site ? "PATCH" : "POST", body);
    if (result.error) setError(result.error);
    else {
      if (site) setSaved(true);
      else { setCreated(result.data!); form.reset(); }
      router.refresh();
    }
    setBusy(false);
  }

  return (
    <form className="form" onSubmit={submit}>
      <Field label="Site adı" name="name" defaultValue={site?.name} placeholder="Örn. Ayşe Diyet" minLength={2} maxLength={60} hint="Giriş sayfasında ve e-postalarda görünür." required />
      <Field label="Site adresi" name="url" type="url" defaultValue={site?.url} placeholder="https://ornek.com" hint={site && "Değişirse gate projesindeki GATE_URL ayarı da aynı olmalı."} required />
      <Field label="Renk" name="color" type="color" defaultValue={site?.color ?? "#17713f"} hint="Giriş sayfasındaki düğmelerin rengi." />
      <SelectField label="Kimler üye olabilir?" name="membership" defaultValue={site?.membership ?? "open"}>
        <option value="open">Herkes üye olabilir</option>
        <option value="invite">Yalnızca davet ettiklerim</option>
      </SelectField>
      <TextAreaField
        label="Girişsiz açılan sayfalar"
        name="publicPaths"
        defaultValue={site?.publicPaths.join("\n")}
        placeholder={"/\n/hakkimda"}
        hint="Her satıra bir adres. / yalnızca ana sayfa, /* bütün site demektir. Boşsa her sayfa giriş ister. Yönetim sayfaları hiç açılmaz."
      />
      {!site && apps.length > 0 && (
        <SelectField label="Giriş bağlantısı" name="clientId" defaultValue="" hint="gate'i zaten çalışan bir site için var olan uygulamayı seç.">
          <option value="">Yeni oluştur</option>
          {apps.map((app) => <option key={app.clientId} value={app.clientId}>{app.name}</option>)}
        </SelectField>
      )}
      {error && <Notice tone="red">{error}</Notice>}
      {saved && <Notice tone="green">Kaydedildi. Siteye yansıması 1 dakikayı bulabilir.</Notice>}
      <Button variant="primary" full type="submit" disabled={busy}>{busy ? "Kaydediliyor…" : site ? "Değişiklikleri kaydet" : "Siteyi ekle"}</Button>
      {created && !created.clientSecret && <Notice tone="green">Site eklendi. Bağlantı bilgileri değişmedi.</Notice>}
      {created?.clientSecret && (
        <div className="secret">
          <strong>Site eklendi. Bunları sitenin gate projesine yaz:</strong>
          <small>AUTH_CLIENT_ID</small>
          <code>{created.clientId}</code>
          <small>AUTH_CLIENT_SECRET</small>
          <code>{created.clientSecret}</code>
          <small>Gizli anahtar yalnızca şimdi gösterilir.</small>
        </div>
      )}
    </form>
  );
}
