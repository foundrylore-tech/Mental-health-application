"use client";
import { useState } from "react";

export default function Page() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function resend(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      setMessage(
        response.ok
          ? "If the address is eligible, a verification email will be sent. Check your inbox and spam folder."
          : "We could not send a verification email right now. Email delivery may not be configured; contact the site administrator or try again later.",
      );
    } catch {
      setMessage("We could not reach email delivery right now. Please try again later.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="font-display text-4xl">Check your inbox</h1>
      <p className="mt-4 text-ink-soft">
        Use the verification link sent to your private email address. You must verify before using Kalma.
        Registration requires working email delivery.
      </p>
      <form onSubmit={resend} className="mt-6 flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="verification-email">
          Email address
        </label>
        <input
          id="verification-email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          className="min-h-12 flex-1 rounded-control border border-line-strong/60 bg-surface px-3"
        />
        <button
          disabled={busy}
          className="min-h-12 rounded-control bg-primary px-4 font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-60"
        >
          {busy ? "Sending…" : "Resend verification"}
        </button>
      </form>
      {message && (
        <p role="status" className="mt-3 text-sm text-ink-soft">
          {message}
        </p>
      )}
    </main>
  );
}
