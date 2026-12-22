"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export function DeleteClientButton({ clientId, clientName }: { clientId: string; clientName: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function remove() {
    if (!confirm(`“${clientName}” uygulaması silinsin mi? Bu işlem geri alınamaz.`)) return;
    setLoading(true);
    const response = await fetch(`/api/oauth-clients/${encodeURIComponent(clientId)}`, { method: "DELETE" });
    if (response.ok) router.refresh();
    else {
      alert("Uygulama silinemedi.");
      setLoading(false);
    }
  }

  return <Button variant="danger" disabled={loading} onClick={remove}>{loading ? "Siliniyor…" : "Sil"}</Button>;
}
