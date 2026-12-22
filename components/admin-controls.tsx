"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

type AdminControlProps = { kind: "user" | "app"; id: string; disabled: boolean };

export function AdminControl({ kind, id, disabled }: AdminControlProps) {
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    const response = await fetch("/api/admin/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, id, disabled: !disabled }),
    });
    if (response.ok) window.location.reload();
    else setBusy(false);
  }

  const label = disabled ? "Etkinleştir" : kind === "user" ? "Engelle" : "Devre dışı bırak";
  return <Button variant={disabled ? "neutral" : "danger"} disabled={busy} onClick={toggle}>{busy ? "Bekle…" : label}</Button>;
}
