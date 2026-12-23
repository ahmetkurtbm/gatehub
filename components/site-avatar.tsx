import type { CSSProperties } from "react";
import { logoUrl, type Site } from "@/lib/sites";

/** Sitenin logosu; yoksa kendi renginde baş harfi. */
export function SiteAvatar({ site }: { site: Site }) {
  const logo = logoUrl(site);
  // eslint-disable-next-line @next/next/no-img-element
  if (logo) return <img className="site-logo" src={logo} alt="" />;
  return <span className="site-logo site-logo-empty" aria-hidden="true" style={{ "--site-color": site.color ?? undefined } as CSSProperties}>{site.name[0].toLocaleUpperCase("tr-TR")}</span>;
}
