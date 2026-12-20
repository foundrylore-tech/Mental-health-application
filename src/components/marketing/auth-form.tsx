"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { getResponseErrorMessage } from "@/lib/http-error";

const subscribeNoop = () => () => {};

export function AuthForm({ mode }: { mode: "sign-in" | "get-started" | "forgot-password" | "reset-password" }) {
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const deletedNotice = useSyncExternalStore(
    subscribeNoop,
    () => mode === "sign-in" && new URLSearchParams(window.location.search).get("deleted") === "1",
    () => false,
  );
  const notice = deletedNotice ? "Your Calma account and private records have been permanently deleted." : "";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSuccessMessage("");
    setBusy(true);
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") || "");
    const password = String(f.get("password") || "");

    try {
      let endpoint = "";
      let payload: Record<string, unknown> = {};

      if (mode === "get-started") {
        if (password !== f.get("confirm")) {
          setError("Passwords do not match.");
          return;
        }
        if (!f.get("age18")) {
          setError("Please confirm you are at least 18.");
          return;
        }
        if (password.length < 12) {
          setError("Use at least 12 characters for your password.");
          return;
        }
        endpoint = "/api/auth/sign-up";
        payload = { email, password, age18: Boolean(f.get("age18")) };
      } else if (mode === "sign-in") {
        endpoint = "/api/auth/sign-in";
        payload = { email, password };
      } else if (mode === "forgot-password") {
        endpoint = "/api/auth/forgot-password";
        payload = { email };
      } else {
        endpoint = "/api/auth/reset-password";
        const params = new URLSearchParams(location.search);
        payload = {
          newPassword: password,
          tokenHash: params.get("token_hash") || params.get("token") || "",
        };
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
        needsVerification?: boolean;
        redirectTo?: string;
      };

      if (!res.ok) {
        setError(
          getResponseErrorMessage(res, data, "We couldn't complete that request. Check your details and try again."),
        );
        return;
      }

      if (mode === "get-started") {
        window.location.assign(data.needsVerification === false ? "/onboarding" : "/verify-email");
      } else if (mode === "sign-in") {
        window.location.assign(data.redirectTo || "/home");
      } else {
        setSuccessMessage(
          mode === "forgot-password"
            ? "If an account matches, password-reset instructions will be sent."
            : "Password updated. You can sign in now.",
        );
      }
    } catch {
      setError("The service is temporarily unavailable. Please try again later.");
    } finally {
      setBusy(false);
    }
  }

  const title = {
    "sign-in": "Welcome back",
    "get-started": "Create your account",
    "forgot-password": "Reset your password",
    "reset-password": "Choose a new password",
  }[mode];

  return (
    <section className="mx-auto w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-card sm:p-8">
      <h1 className="font-display text-3xl text-ink">{title}</h1>
      <p className="mt-2 text-sm text-ink-soft">
        {mode === "get-started"
          ? "Your email stays private and is never shown on your public profile."
          : "Your email is private to your account."}
      </p>

      {notice ? (
        <p role="status" className="mt-4 rounded-control border border-primary/30 bg-primary-soft px-3.5 py-2.5 text-sm text-primary-ink">
          {notice}
        </p>
      ) : null}

      <form className="mt-6 space-y-4" onSubmit={submit}>
        {mode !== "reset-password" && (
          <label className="block text-sm font-medium">
            Email address
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              className="mt-1 min-h-12 w-full rounded-control border border-line-strong/60 bg-canvas px-3"
            />
          </label>
        )}

        {mode !== "forgot-password" && (
          <label className="block text-sm font-medium">
            {mode === "reset-password" ? "New password" : "Password"}
            <span className="mt-1 flex">
              <input
                name="password"
                type={show ? "text" : "password"}
                autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                minLength={12}
                required
                className="min-h-12 w-full rounded-l-control border border-line-strong/60 bg-canvas px-3"
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                className="min-h-12 rounded-r-control border border-l-0 border-line-strong/60 px-3 text-sm text-ink-soft hover:bg-sunken"
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? "Hide" : "Show"}
              </button>
            </span>
            {mode !== "sign-in" && <span className="mt-1 block text-xs text-ink-soft">At least 12 characters.</span>}
          </label>
        )}

        {mode === "get-started" && (
          <>
            <label className="block text-sm font-medium">
              Confirm password
              <input
                name="confirm"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                required
                className="mt-1 min-h-12 w-full rounded-control border border-line-strong/60 bg-canvas px-3"
              />
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-2.5 py-1 text-sm text-ink-soft">
              <input type="checkbox" name="age18" required className="mt-1 size-4 shrink-0 accent-primary" />
              <span>
                I confirm I am at least 18 years old. This is a self-declaration, not verified age assurance.
              </span>
            </label>
          </>
        )}

        {successMessage && (
          <p role="status" className="rounded-control bg-success-soft p-3 text-sm text-success-ink">
            {successMessage}
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-control bg-error-soft p-3 text-sm text-error-ink">
            {error}
          </p>
        )}

        <button
          disabled={busy}
          className="min-h-12 w-full rounded-control bg-primary px-4 font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-60"
        >
          {busy
            ? "Please wait…"
            : mode === "sign-in"
              ? "Sign in"
              : mode === "get-started"
                ? "Create account"
                : mode === "forgot-password"
                  ? "Send reset instructions"
                  : "Update password"}
        </button>
      </form>

      <nav className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-primary-ink" aria-label="Account links">
        {mode !== "sign-in" && (
          <Link href="/sign-in" className="inline-flex min-h-11 items-center underline underline-offset-4">
            Sign in
          </Link>
        )}
        {mode === "sign-in" && (
          <Link href="/forgot-password" className="inline-flex min-h-11 items-center underline underline-offset-4">
            Forgot password?
          </Link>
        )}
        {mode === "sign-in" && (
          <Link href="/get-started" className="inline-flex min-h-11 items-center underline underline-offset-4">
            Create account
          </Link>
        )}
      </nav>
    </section>
  );
}
