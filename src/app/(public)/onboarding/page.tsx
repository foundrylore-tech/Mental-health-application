"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getResponseErrorMessage } from "@/lib/http-error";

export default function Page() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [handle, setHandle] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function availability(v: string) {
    setHandle(v);
    if (v.trim().length < 3) {
      setStatus("");
      return;
    }
    try {
      const r = await fetch(`/api/handles?handle=${encodeURIComponent(v.trim())}`);
      const d = (await r.json().catch(() => ({}))) as { available?: boolean; error?: string };
      if (!r.ok && r.status !== 409 && r.status !== 400) {
        setStatus(getResponseErrorMessage(r, d, "Could not check right now"));
        return;
      }
      setStatus(d.available ? "Available" : d.error || "Unavailable or invalid");
    } catch {
      setStatus("Could not check right now");
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const f = new FormData(e.currentTarget);
      const r = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          handle: handle.trim(),
          age18: f.has("age18"),
          terms: f.has("terms"),
          privacy: f.has("privacy"),
          guidelines: f.has("guidelines"),
        }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setError(getResponseErrorMessage(r, d, "Please try again."));
        return;
      }
      router.push("/home");
      router.refresh();
    } catch {
      setError("Could not save your setup right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl px-5 py-10 sm:py-12">
      <p className="text-sm font-semibold uppercase tracking-wider text-primary-ink">Step 5 &amp; 6 · Your space</p>
      <h1 className="mt-2 font-display text-4xl">Make this space yours</h1>
      <p className="mt-3 text-ink-soft">
        Choose a pseudonymous name (for example, QuietWillow or GentleRain). Never use your real name or private email.
      </p>

      <form onSubmit={submit} className="mt-8 space-y-5 rounded-card border border-line bg-surface p-5 shadow-card sm:p-6">
        <label className="block text-sm font-medium">
          Public handle
          <input
            required
            minLength={3}
            maxLength={20}
            value={handle}
            onChange={(e) => void availability(e.target.value)}
            placeholder="e.g. QuietWillow"
            className="mt-2 min-h-12 w-full rounded-control border border-line-strong/60 bg-canvas px-3"
          />
          <span aria-live="polite" className="mt-1 block text-sm text-ink-soft">
            {status}
          </span>
        </label>

        <div className="border-t border-line pt-4">
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold leading-snug text-ink">
              Important information (working drafts)
            </legend>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-sm leading-relaxed text-ink-soft">
              <input type="checkbox" name="age18" required className="mt-1 size-4 shrink-0 accent-primary" />
              <span>I confirm I am 18 or older (self-declaration, not verified age assurance).</span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-sm leading-relaxed text-ink-soft">
              <input type="checkbox" name="terms" required className="mt-1 size-4 shrink-0 accent-primary" />
              <span>
                I accept the{" "}
                <Link href="/legal/terms" className="text-primary-ink underline underline-offset-4">
                  Terms of Use draft
                </Link>
                .
              </span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-sm leading-relaxed text-ink-soft">
              <input type="checkbox" name="privacy" required className="mt-1 size-4 shrink-0 accent-primary" />
              <span>
                I accept the{" "}
                <Link href="/legal/privacy" className="text-primary-ink underline underline-offset-4">
                  Privacy Notice draft
                </Link>
                .
              </span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-sm leading-relaxed text-ink-soft">
              <input type="checkbox" name="guidelines" required className="mt-1 size-4 shrink-0 accent-primary" />
              <span>
                I accept the{" "}
                <Link href="/legal/community-guidelines" className="text-primary-ink underline underline-offset-4">
                  Community Guidelines draft
                </Link>{" "}
                and understand Calma is not emergency care.
              </span>
            </label>
          </fieldset>
        </div>

        {error && (
          <p role="alert" className="rounded-control bg-error-soft p-3 text-sm text-error-ink">
            {error}
          </p>
        )}

        <button
          disabled={busy}
          className="min-h-12 w-full rounded-control bg-primary px-5 font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-60 sm:w-auto"
        >
          {busy ? "Saving…" : "Complete setup"}
        </button>
      </form>
    </div>
  );
}
