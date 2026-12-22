import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/brand";

type AuthCardProps = { title: string; description: string; backToLogin?: boolean; children: ReactNode };

/** Giriş, parola sıfırlama, iki adımlı doğrulama ve izin ekranlarının ortak kutusu. */
export function AuthCard({ title, description, backToLogin = false, children }: AuthCardProps) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Brand />
        <header>
          <h1>{title}</h1>
          <p>{description}</p>
        </header>
        <div className="auth-body">{children}</div>
        {backToLogin && <Link className="auth-link" href="/login">Giriş ekranına dön</Link>}
      </section>
    </main>
  );
}
