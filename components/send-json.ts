/** Yönetim uçlarına istek yollar; hata varsa ekranda gösterilecek mesajı döner. */
export async function sendJson<T = unknown>(url: string, method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown): Promise<{ data?: T; error?: string }> {
  try {
    const isFile = body instanceof Blob;
    const response = await fetch(url, { method, headers: isFile ? undefined : { "content-type": "application/json" }, body: isFile ? body : JSON.stringify(body ?? {}) });
    const data = await response.json().catch(() => ({}));
    return response.ok ? { data } : { error: data.error ?? "İşlem tamamlanamadı." };
  } catch {
    return { error: "Sunucuya ulaşılamadı. Tekrar dene." };
  }
}
