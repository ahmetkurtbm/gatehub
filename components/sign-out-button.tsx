"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const [loading, setLoading] = useState(false);

  async function signOut() {
    setLoading(true);
    await authClient.signOut({ fetchOptions: { onSuccess: () => { window.location.href = "/login"; } } });
  }

  return <Button disabled={loading} onClick={signOut}><LogOut size={16} />{loading ? "Çıkılıyor…" : "Çıkış yap"}</Button>;
}
