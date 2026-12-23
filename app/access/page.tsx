import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { auth, isAdminUser } from "@/lib/auth";
import { pageSite, sitePageMetadata, type SearchParams } from "@/lib/page-site";
import { siteAccess, type AccessRefusal } from "@/lib/sites";

export const generateMetadata = ({ searchParams }: { searchParams: SearchParams }) => sitePageMetadata("Siteye giriş", searchParams);

const reasons: Record<AccessRefusal, { title: string; text: string }> = {
  closed: { title: "Site şu an kapalı", text: "Site geçici olarak kapalı. Daha sonra yeniden dene." },
  unverified: { title: "E-posta adresin doğrulanmamış", text: "Bu siteye girmek için e-posta adresini doğrulaman gerekiyor." },
  blocked: { title: "Bu siteye giremezsin", text: "Site yönetimi bu hesabın girişini kapattı." },
  "not-invited": { title: "Bu site yalnızca davetlilere açık", text: "Site yönetiminden bu adresi davet etmesini iste." },
};

/** Girişi başaran ama bu siteye girmesine izin olmayan kişi buraya gelir (lib/auth.ts, postLogin). */
export default async function AccessPage({ searchParams }: { searchParams: SearchParams }) {
  const [site, session] = await Promise.all([pageSite(searchParams), auth.api.getSession({ headers: await headers() })]);
  if (!site || !session) redirect("/login");
  const { refusal } = await siteAccess(site, session.user, isAdminUser(session.user));
  // Bu arada izin verilmiş: giriş baştan başlasın.
  if (!refusal) redirect(site.url);
  const { title, text } = reasons[refusal];
  return (
    <AuthCard title={title} description={`${session.user.email} hesabıyla giriş yaptın. ${text}`} site={site}>
      <a className="btn btn-primary btn-full" href={site.url}>{refusal === "closed" ? "Siteye dön" : "Başka hesapla dene"}</a>
    </AuthCard>
  );
}
