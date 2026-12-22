"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

export function PermissionRevoke({ consentId }: { consentId: string }) {
  const [busy, setBusy] = useState(false);

  async function revoke() {
    if (!confirm("Bu uygulamanın hesap erişimi kaldırılsın mı?")) return;
    setBusy(true);
    const response = await fetch(`/api/permissions/${consentId}`, { method: "DELETE" });
    if (response.ok) window.location.reload();
    else setBusy(false);
  }

  return <Button variant="danger" disabled={busy} onClick={revoke}>{busy ? "Kaldırılıyor…" : "Erişimi kaldır"}</Button>;
}
