import { APP_NAME } from "@/lib/app-name";

export type SiteBrand = { name: string; logo: string | null };

/** Site verilmezse yeşil anahtar deliği ve kırmızı nokta; sekme ikonu (app/icon.svg) ile aynı çizim. */
export function Brand({ site }: { site?: SiteBrand }) {
  if (site) {
    return (
      <span className="brand">
        {/* Logo veritabanından gelir ve küçüktür; next/image gerekmez. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {site.logo && <img className="brand-logo" src={site.logo} alt="" />}
        {site.name}
      </span>
    );
  }
  return (
    <span className="brand">
      <svg aria-hidden="true" viewBox="0 0 32 32" width="28" height="28">
        <rect width="32" height="32" rx="8" fill="#17713f" />
        <path d="M16 8a5 5 0 0 0-2.4 9.4L12 24h8l-1.6-6.6A5 5 0 0 0 16 8Z" fill="#fff" />
        <circle cx="16" cy="13" r="2" fill="#c3272b" />
      </svg>
      {APP_NAME}
    </span>
  );
}
