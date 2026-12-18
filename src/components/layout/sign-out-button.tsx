"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useNavigationGuard } from "./navigation-guard";

export function SignOutButton() {
  const router = useRouter();
  const { clearPrivateStateOnSignOut } = useNavigationGuard();
  const [busy, setBusy] = useState(false);

  async function handleSignOut() {
    if (busy) return;
    clearPrivateStateOnSignOut();
    setBusy(true);
    try {
      await fetch("/api/auth/sign-out", { method: "POST" });
      router.push("/sign-in");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void handleSignOut()}
      className="min-h-10 rounded-control px-3 text-sm font-medium text-ink-soft transition-colors hover:bg-sunken hover:text-ink disabled:opacity-60"
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
