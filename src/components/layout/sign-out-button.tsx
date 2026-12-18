"use client";
import { useState } from "react";
import { useNavigationGuard } from "./navigation-guard";

export function SignOutButton() {
  const { clearPrivateStateOnSignOut } = useNavigationGuard();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSignOut() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST" });
      const data = (await response.json().catch(() => null)) as { ok?: boolean } | null;
      if (!response.ok || data?.ok !== true) {
        throw new Error("Sign out not confirmed");
      }
      clearPrivateStateOnSignOut();
      window.location.replace("/sign-in");
    } catch {
      setError("Unable to confirm sign out. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
    <button
      type="button"
      disabled={busy}
      onClick={() => void handleSignOut()}
      className="min-h-10 rounded-control px-3 text-sm font-medium text-ink-soft transition-colors hover:bg-sunken hover:text-ink disabled:opacity-60"
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
    {error && <p role="alert" className="text-sm text-error-ink">{error}</p>}
    </div>
  );
}
