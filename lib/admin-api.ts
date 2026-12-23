import "server-only";

import { headers } from "next/headers";
import { auth, isAdminUser } from "@/lib/auth";
import { InputError } from "@/lib/site-input";

export const errorJson = (message: string, status: number) => Response.json({ error: message }, { status });

/** Yalnızca auth yöneticisinin kullanabildiği uçların ortak kontrolü. */
export async function asAdmin(run: (adminId: string) => Promise<Response>) {
  const requestHeaders = await headers();
  // Çerez, aynı alan adındaki bir müşteri sitesinden gelen istekte de gider; istek auth'un kendi sayfasından olmalı.
  const origin = requestHeaders.get("origin");
  if (origin && origin !== new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin) return errorJson("Yetkisiz.", 403);
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session || !isAdminUser(session.user)) return errorJson("Yetkisiz.", 403);
  try {
    return await run(session.user.id);
  } catch (error) {
    if (error instanceof InputError) return errorJson(error.message, 400);
    if (error instanceof SyntaxError) return errorJson("Geçersiz istek.", 400);
    console.error("Site işlemi tamamlanamadı:", error);
    return errorJson("İşlem tamamlanamadı.", 500);
  }
}
