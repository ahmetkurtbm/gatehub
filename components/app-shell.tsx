import Link from "next/link";
import type { ReactNode } from "react";
import { AppWindow, Globe, ShieldCheck, UsersRound } from "lucide-react";
import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/sign-out-button";

type Page = "sites" | "apps" | "account" | "admin";

type AppShellProps = { current: Page; name: string; email: string; isAdmin: boolean; children: ReactNode };

const links = [
  { page: "sites", href: "/sites", label: "Siteler", icon: Globe, adminOnly: true },
  { page: "apps", href: "/dashboard", label: "Uygulamalar", icon: AppWindow, adminOnly: true },
  { page: "account", href: "/account", label: "Hesap ve güvenlik", icon: ShieldCheck, adminOnly: false },
  { page: "admin", href: "/admin", label: "Yönetim", icon: UsersRound, adminOnly: true },
] as const;

/** Oturum açıldıktan sonraki sayfaların iskeleti: solda menü, sağda içerik. */
export function AppShell({ current, name, email, isAdmin, children }: AppShellProps) {
  return (
    <div className="shell">
      <aside className="sidebar">
        <Link href="/dashboard"><Brand /></Link>
        <nav className="nav" aria-label="Ana menü">
          {links.filter((link) => isAdmin || !link.adminOnly).map(({ page, href, label, icon: Icon }) => (
            <Link key={page} href={href} aria-current={page === current ? "page" : undefined}>
              <Icon size={18} />{label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-user">
          <div><strong>{name}</strong><small>{email}</small></div>
          <SignOutButton />
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}
