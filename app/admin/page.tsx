import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminControl } from "@/components/admin-controls";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, Empty, Field, PageHead } from "@/components/ui";
import { auth, isAdminUser } from "@/lib/auth";
import { maskEmail } from "@/lib/account-guard";
import { isDemoMode, query } from "@/lib/db";

export const metadata = { title: "Yönetim" };

type Filters = { q?: string; userStatus?: string; appStatus?: string; action?: string };

export default async function AdminPage({ searchParams }: { searchParams: Promise<Filters> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isAdminUser(session.user)) notFound();

  const filters = await searchParams;
  const q = filters.q?.trim() ?? "";
  // The demo admin is public: hide other people's emails, and don't let search probe them either.
  const demo = isDemoMode();
  const matchEmail = !demo;
  const showEmail = (email: string) => (demo && email !== session.user.email ? maskEmail(email) : email);

  const [users, apps, logs] = await Promise.all([
    // An empty filter is passed as '' and matches everything ("ilike '%%'").
    query<{id:string;name:string;email:string;role:string|null;banned:boolean|null}>(
      `select "id","name","email","role","banned" from "user"
       where ("name" ilike '%'||$1||'%' or ($3 and "email" ilike '%'||$1||'%'))
         and ($2 = '' or ($2 = 'banned' and "banned" is true) or ($2 = 'active' and "banned" is not true))
       order by "createdAt" desc limit 100`,[q,filters.userStatus??"",matchEmail]),
    query<{id:string;name:string|null;clientId:string;disabled:boolean|null}>(
      `select "id","name","clientId","disabled" from "oauthClient"
       where (coalesce("name",'') ilike '%'||$1||'%' or "clientId" ilike '%'||$1||'%')
         and ($2 = '' or ($2 = 'disabled' and "disabled" is true) or ($2 = 'active' and "disabled" is not true))
       order by "createdAt" desc limit 100`,[q,filters.appStatus??""]),
    query<{id:string;action:string;createdAt:Date;userEmail:string|null}>(
      `select l."id",l."action",l."createdAt",u."email" as "userEmail" from "auditLog" l left join "user" u on u."id" = l."userId"
       where l."action" ilike '%'||$1||'%' and ($2 = '' or l."action" ilike '%'||$2||'%' or ($3 and u."email" ilike '%'||$2||'%'))
       order by l."createdAt" desc limit 150`,[filters.action??"",q,matchEmail]),
  ]);

  return (
    <AppShell current="admin" name={session.user.name} email={session.user.email} isAdmin>
      <PageHead title="Yönetim">Kullanıcıları, uygulamaları ve son güvenlik hareketlerini kontrol et.</PageHead>
      <div className="stack">
        <form className="filters" method="get">
          <Field label="Ara" name="q" defaultValue={q} placeholder="Ad, uygulama veya olay" />
          <label className="field">
            Kullanıcı durumu
            <select className="input" name="userStatus" defaultValue={filters.userStatus ?? ""}>
              <option value="">Tümü</option>
              <option value="active">Aktif</option>
              <option value="banned">Engelli</option>
            </select>
          </label>
          <label className="field">
            Uygulama durumu
            <select className="input" name="appStatus" defaultValue={filters.appStatus ?? ""}>
              <option value="">Tümü</option>
              <option value="active">Aktif</option>
              <option value="disabled">Kapalı</option>
            </select>
          </label>
          <Field label="Olay" name="action" defaultValue={filters.action ?? ""} placeholder="auth.login" />
          <div className="actions">
            <Button variant="primary" type="submit">Filtrele</Button>
            <Link className="btn btn-neutral" href="/admin">Temizle</Link>
          </div>
        </form>

        <Card title="Kullanıcılar" description={`${users.length} sonuç`}>
          {users.length === 0 && <Empty title="Kullanıcı bulunamadı">Filtreleri değiştirip tekrar dene.</Empty>}
          <ul className="rows">
            {users.map((user) => (
              <li className="row" key={user.id}>
                <div className="row-main">
                  <strong>{user.name}{user.banned && <Badge tone="red">Engelli</Badge>}</strong>
                  <small>{showEmail(user.email)} · {user.role === "admin" ? "Yönetici" : "Kullanıcı"}</small>
                </div>
                {user.id !== session.user.id && <AdminControl kind="user" id={user.id} disabled={Boolean(user.banned)} />}
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Uygulamalar" description={`${apps.length} sonuç`}>
          {apps.length === 0 && <Empty title="Uygulama bulunamadı">Kayıtlı uygulamalar burada listelenir.</Empty>}
          <ul className="rows">
            {apps.map((app) => (
              <li className="row" key={app.id}>
                <div className="row-main">
                  <strong>{app.name ?? app.clientId}{app.disabled && <Badge tone="red">Kapalı</Badge>}</strong>
                  <small>{app.clientId}</small>
                </div>
                <AdminControl kind="app" id={app.clientId} disabled={Boolean(app.disabled)} />
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Güvenlik kayıtları" description={`${logs.length} sonuç`}>
          {logs.length === 0 && <Empty title="Kayıt bulunamadı">Giriş ve yetki olayları burada listelenir.</Empty>}
          <ul className="rows">
            {logs.map((log) => (
              <li className="row" key={log.id}>
                <div className="row-main">
                  <code>{log.action}</code>
                  <small>{log.userEmail ? showEmail(log.userEmail) : "Sistem"}</small>
                </div>
                <time className="text-sm" dateTime={log.createdAt.toISOString()}>{log.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</time>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </AppShell>
  );
}
