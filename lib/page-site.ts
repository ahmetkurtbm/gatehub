import "server-only";
import type { Metadata } from "next";
import { cache } from "react";
import { APP_NAME } from "@/lib/app-name";
import { findSite } from "@/lib/sites";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const siteByClient = cache((clientId: string) => findSite("clientId", clientId));

/** Bu sayfa hangi site için açıldı? Adresteki client_id yalnızca görünümü seçer. */
export async function pageSite(searchParams: SearchParams) {
  const { client_id: clientId } = await searchParams;
  return typeof clientId === "string" ? siteByClient(clientId) : null;
}

/** Sekme başlığında auth yerine sitenin adı yazar. */
export async function sitePageMetadata(title: string, searchParams: SearchParams): Promise<Metadata> {
  const site = await pageSite(searchParams);
  return { title: { absolute: `${title} · ${site?.name ?? APP_NAME}` } };
}
