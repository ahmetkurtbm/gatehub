"use client";

import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

export function ConsentActions({ scope }: { scope?: string }) {
  const [loading, setLoading] = useState<"accept" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(accept: boolean) {
    setLoading(accept ? "accept" : "deny");
    setError(null);

    const result = await authClient.oauth2.consent({
      accept,
      scope: accept ? scope : undefined,
    });

    if (result.error) {
      setError(authErrorMessage(result.error, "İzin tercihi kaydedilemedi."));
      setLoading(null);
      return;
    }

    if (result.data?.url) {
      window.location.assign(result.data.url);
      return;
    }

    setError("Yönlendirme adresi alınamadı.");
    setLoading(null);
  }

  return (
    <div className="form">
      {error && <Notice tone="red">{error}</Notice>}
      <Button variant="primary" full disabled={loading !== null} onClick={() => decide(true)}>
        {loading === "accept" ? "Bağlanıyor…" : "İzin ver ve devam et"}
      </Button>
      <Button full disabled={loading !== null} onClick={() => decide(false)}>
        {loading === "deny" ? "Reddediliyor…" : "Reddet"}
      </Button>
    </div>
  );
}
