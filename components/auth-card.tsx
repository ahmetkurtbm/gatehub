import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Brand } from "@/components/brand";
import { backgroundUrl, logoUrl, type Site } from "@/lib/sites";

type AuthCardProps = { title: string; description: string; site?: Site | null; backToLogin?: boolean; children?: ReactNode };

/** Sitenin rengi yeşilin yerine geçer; koyu tonu aynı renkten türetilir. Arka plan resmi yoksa sayfa sitenin açık renginde kalır. */
function siteStyle(site: Site) {
  const { color } = site;
  const background = backgroundUrl(site);
  return {
    ...(color && { "--green": color, "--green-dark": `color-mix(in srgb, ${color} 80%, black)`, "--green-soft": `color-mix(in srgb, ${color} 12%, white)` }),
    ...(background && { "--site-image": `url("${background}")` }),
  } as CSSProperties;
}

/** Giriş, parola sıfırlama, iki adımlı doğrulama ve izin ekranlarının ortak kutusu. Site verilirse onun adı, logosu, rengi ve arka plan resmi görünür. */
export function AuthCard({ title, description, site, backToLogin = false, children }: AuthCardProps) {
  return (
    <main className={site ? "auth-page auth-site" : "auth-page"} style={site ? siteStyle(site) : undefined}>
      <section className="auth-card">
        <Brand site={site ? { name: site.name, logo: logoUrl(site) } : undefined} />
        <header>
          <h1>{title}</h1>
          <p>{description}</p>
        </header>
        {children && <div className="auth-body">{children}</div>}
        {backToLogin && (site
          ? <a className="auth-link" href={site.url}>{site.name} sitesine dön</a>
          : <Link className="auth-link" href="/login">Giriş ekranına dön</Link>)}
      </section>
    </main>
  );
}
