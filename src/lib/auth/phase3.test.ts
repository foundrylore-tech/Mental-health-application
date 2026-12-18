import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeConfirmedSignOut } from "@/lib/auth/sign-out-client";
import { getRequestOrigin, safeRedirectPath, verifySameOrigin } from "@/lib/supabase/origin";

const state = vi.hoisted(() => ({
  hasConfig: true,
  signOutError: false as boolean | unknown,
  signOutThrows: false,
  signOutCalls: [] as Array<{ scope?: string } | undefined>,
  origin: "https://kalma.example",
  user: null as null | { id: string; email?: string; email_confirmed_at?: string | null },
  accessRow: null as null | { id: string; user_id: string; role: string; account_status: string },
  profileRow: null as null | { id: string; user_id: string; handle: string; normalized_handle: string; onboarding_completed: boolean },
  handleAvailable: true,
  insertedProfiles: [] as Array<Record<string, unknown>>,
  insertedConsents: [] as Array<Record<string, unknown>>,
  signUpCalls: [] as Array<Record<string, unknown>>,
  forgotCalls: [] as Array<Record<string, unknown>>,
  rateLimitAllowed: true,
  rateLimitStatus: null as null | "allowed" | "limited" | "unavailable",
}));

vi.mock("@/lib/rate-limit", () => ({
  RATE_LIMIT_UNAVAILABLE_MESSAGE: "Service protection check is temporarily unavailable. Please try again shortly.",
  checkRateLimit: vi.fn(async () => {
    const status = state.rateLimitStatus ?? (state.rateLimitAllowed ? "allowed" : "limited");
    return {
      status,
      allowed: status === "allowed",
      limited: status === "limited",
      unavailable: status === "unavailable",
    };
  }),
  requestAddress: vi.fn(() => "127.0.0.1"),
}));

function makeSupabaseMock() {
  return {
    auth: {
      signOut: vi.fn(async (options?: { scope?: string }) => {
        state.signOutCalls.push(options);
        if (options?.scope === "local") {
          return { error: null };
        }
        if (state.signOutThrows) throw new Error("private-provider-canary");
        if (state.signOutError === true) {
          return { error: { message: "private-provider-canary" } };
        }
        if (state.signOutError && typeof state.signOutError === "object") {
          return { error: state.signOutError };
        }
        return { error: null };
      }),
      signUp: vi.fn(async (args: Record<string, unknown>) => {
        state.signUpCalls.push(args);
        return { data: { user: { id: "u1" }, session: null }, error: null };
      }),
      resetPasswordForEmail: vi.fn(async (email: string, options: Record<string, unknown>) => {
        state.forgotCalls.push({ email, options });
        return { data: {}, error: null };
      }),
      getUser: vi.fn(async () => ({
        data: { user: state.user },
        error: state.user ? null : { message: "Not authenticated" },
      })),
    },
    rpc: vi.fn(async () => ({ data: state.handleAvailable, error: null })),
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(async () => {
            if (table === "user_access") return { data: state.accessRow, error: null };
            if (table === "profiles") return { data: state.profileRow, error: null };
            return { data: null, error: null };
          }),
        })),
      })),
      upsert: vi.fn(() => ({
        select: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({ data: state.accessRow, error: null })),
        })),
        then: (resolve: (v: { error: null }) => void) => Promise.resolve({ error: null }).then(resolve),
      })),
      insert: vi.fn(async (rows: unknown) => {
        if (table === "profiles") state.insertedProfiles.push(rows as Record<string, unknown>);
        if (table === "user_consents" && Array.isArray(rows)) state.insertedConsents.push(...rows);
        return { error: null };
      }),
    })),
  };
}

vi.mock("@/lib/supabase/server", () => ({
  hasSupabaseConfig: vi.fn(() => state.hasConfig),
  createSupabaseServerClient: vi.fn(async () => makeSupabaseMock()),
  createSupabaseRouteClient: vi.fn(async (request: Request) => ({
    supabase: makeSupabaseMock(),
    applyCookies: <T>(res: T) => res,
    origin: getRequestOrigin(request),
  })),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

import { POST as forgotPost } from "@/app/api/auth/forgot-password/route";
import { POST as signOutPost } from "@/app/api/auth/sign-out/route";
import { POST as signUpPost } from "@/app/api/auth/sign-up/route";
import { POST as onboardingPost } from "@/app/api/onboarding/route";
import { requireRole, requireUser } from "@/lib/auth/access";

describe("Phase 3 & Supabase Auth — Origin, Redirects, Onboarding & RBAC", () => {
  beforeEach(() => {
    state.hasConfig = true;
    state.signOutError = false;
    state.signOutThrows = false;
    state.signOutCalls = [];
    state.user = null;
    state.accessRow = null;
    state.profileRow = null;
    state.handleAvailable = true;
    state.insertedProfiles = [];
    state.insertedConsents = [];
    state.signUpCalls = [];
    state.forgotCalls = [];
    state.rateLimitAllowed = true;
    state.rateLimitStatus = null;
    vi.unstubAllEnvs();
  });

  it("confirms sign out only when the provider succeeds, with safe errors", async () => {
    const request = () => new Request("http://localhost:3000/api/auth/sign-out", { method: "POST" });
    const success = await signOutPost(request());
    expect(success.status).toBe(200);
    expect(await success.json()).toEqual({ ok: true });
    for (const scenario of ["error", "retryable", "throw", "missing"] as const) {
      state.signOutError =
        scenario === "error"
          ? true
          : scenario === "retryable"
            ? new AuthRetryableFetchError("network timeout", 503)
            : false;
      state.signOutThrows = scenario === "throw";
      state.hasConfig = scenario !== "missing";
      const failed = await signOutPost(request());
      expect(failed.status).toBe(503);
      const text = await failed.text();
      expect(text).not.toContain("private-provider-canary");
      expect(text).not.toContain('"ok":true');
      expect(failed.headers.get("cache-control")).toContain("no-store");
    }
  });

  it("handles already-expired and repeated sign-out deliberately while preserving drafts on 503 and clearing on 200", async () => {
    const request = () => new Request("http://localhost:3000/api/auth/sign-out", { method: "POST" });

    for (const expiredErr of [
      new AuthSessionMissingError(),
      new AuthApiError("Session not found", 404, "session_not_found"),
      new AuthApiError("Refresh token not found", 400, "refresh_token_not_found"),
      new AuthApiError("User not found", 404, "user_not_found"),
    ]) {
      state.signOutCalls = [];
      state.signOutError = expiredErr;
      const res = await signOutPost(request());
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(state.signOutCalls).toContainEqual({ scope: "local" });
    }

    // Repeat sign-out remains idempotent
    state.signOutError = new AuthSessionMissingError();
    const repeat = await signOutPost(request());
    expect(repeat.status).toBe(200);

    // Client sign-out preserves active private draft on 503/network failure and clears + navigates on 200
    let draftPreserved = true;
    const clearPrivateState = vi.fn(() => {
      draftPreserved = false;
    });
    const replaceLocation = vi.fn();

    const failClient = await executeConfirmedSignOut({
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ message: "Unavailable" }), { status: 503 })),
      clearPrivateState,
      replaceLocation,
    });
    expect(failClient).toEqual({ ok: false, error: "Unable to confirm sign out. Please try again." });
    expect(draftPreserved).toBe(true);
    expect(clearPrivateState).not.toHaveBeenCalled();
    expect(replaceLocation).not.toHaveBeenCalled();

    const okClient = await executeConfirmedSignOut({
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })),
      clearPrivateState,
      replaceLocation,
    });
    expect(okClient).toEqual({ ok: true });
    expect(draftPreserved).toBe(false);
    expect(clearPrivateState).toHaveBeenCalledTimes(1);
    expect(replaceLocation).toHaveBeenCalledWith("/sign-in");
  });

  it("derives current app origin safely, blocks open redirects, and validates same-origin CSRF", () => {
    const req = new Request("http://localhost:3000/api/auth/sign-up", {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "ais-dev-example.run.app",
      },
    });
    expect(getRequestOrigin(req)).toBe("https://ais-dev-example.run.app");

    const spoofed = new Request("http://localhost:3000/api/auth/sign-up", {
      headers: { "x-forwarded-host": "evil.com/path?x=1" },
    });
    expect(getRequestOrigin(spoofed)).toBe("http://localhost:3000");

    expect(safeRedirectPath("/home")).toBe("/home");
    expect(safeRedirectPath("//evil.com", "/home")).toBe("/home");
    expect(safeRedirectPath("https://evil.com", "/home")).toBe("/home");

    const crossSite = new Request("http://localhost:3000/api/mood-entries", {
      method: "POST",
      headers: { origin: "https://attacker.example", host: "localhost:3000" },
    });
    expect(verifySameOrigin(crossSite)).toBe(false);
  });

  it("sets Supabase emailRedirectTo and reset redirectTo to the current app origin and enforces signup controls", async () => {
    const unsetClosed = await signUpPost(
      new Request("http://localhost:3000/api/auth/sign-up", {
        method: "POST",
        body: JSON.stringify({ email: "a@example.com", password: "longpassword123", age18: true }),
      }),
    );
    expect(unsetClosed.status).toBe(403);
    expect(state.signUpCalls).toHaveLength(0);

    vi.stubEnv("AUTH_SIGNUP_ENABLED", "false");
    const closed = await signUpPost(
      new Request("http://localhost:3000/api/auth/sign-up", {
        method: "POST",
        body: JSON.stringify({ email: "a@example.com", password: "longpassword123", age18: true }),
      }),
    );
    expect(closed.status).toBe(403);
    expect(state.signUpCalls).toHaveLength(0);

    vi.stubEnv("AUTH_SIGNUP_ENABLED", "true");
    const ok = await signUpPost(
      new Request("http://localhost:3000/api/auth/sign-up", {
        method: "POST",
        headers: {
          "x-forwarded-proto": "https",
          "x-forwarded-host": "kalma.app",
          origin: "https://kalma.app",
        },
        body: JSON.stringify({ email: "a@example.com", password: "longpassword123", age18: true }),
      }),
    );
    expect(ok.status).toBe(200);
    expect(state.signUpCalls[0]?.options).toEqual({
      emailRedirectTo: "https://kalma.app/auth/callback?next=/onboarding",
    });

    const resetReq = await forgotPost(
      new Request("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "x-forwarded-proto": "https",
          "x-forwarded-host": "kalma.app",
          origin: "https://kalma.app",
        },
        body: JSON.stringify({ email: "a@example.com" }),
      }),
    );
    expect(resetReq.status).toBe(200);
    expect(state.forgotCalls[0]?.options).toEqual({
      redirectTo: "https://kalma.app/auth/callback?next=/reset-password",
    });
  });

  it("fails safely with 503 when Supabase secrets or rate-limit backend are missing", async () => {
    vi.stubEnv("AUTH_SIGNUP_ENABLED", "true");
    state.rateLimitStatus = "unavailable";
    const rlUnavailable = await signUpPost(
      new Request("http://localhost:3000/api/auth/sign-up", {
        method: "POST",
        body: JSON.stringify({ email: "a@example.com", password: "longpassword123", age18: true }),
      }),
    );
    expect(rlUnavailable.status).toBe(503);

    state.rateLimitStatus = null;
    state.hasConfig = false;
    const res = await signUpPost(
      new Request("http://localhost:3000/api/auth/sign-up", {
        method: "POST",
        body: JSON.stringify({ email: "a@example.com", password: "longpassword123", age18: true }),
      }),
    );
    expect(res.status).toBe(503);
  });

  it("enforces verification, handle checks, and accurate consent recording on onboarding", async () => {
    const unauth = await onboardingPost(
      new Request("http://localhost:3000/api/onboarding", {
        method: "POST",
        body: JSON.stringify({ handle: "QuietWillow", age18: true, terms: true, privacy: true, guidelines: true }),
      }),
    );
    expect(unauth.status).toBe(401);

    state.user = { id: "u1", email: "u1@example.com", email_confirmed_at: "2026-12-13T00:00:00Z" };

    const missingConsents = await onboardingPost(
      new Request("http://localhost:3000/api/onboarding", {
        method: "POST",
        body: JSON.stringify({ handle: "QuietWillow", age18: true, terms: false, privacy: true, guidelines: true }),
      }),
    );
    expect(missingConsents.status).toBe(400);

    state.handleAvailable = false;
    const dupHandle = await onboardingPost(
      new Request("http://localhost:3000/api/onboarding", {
        method: "POST",
        body: JSON.stringify({ handle: "QuietWillow", age18: true, terms: true, privacy: true, guidelines: true }),
      }),
    );
    expect(dupHandle.status).toBe(409);

    state.handleAvailable = true;
    const ok = await onboardingPost(
      new Request("http://localhost:3000/api/onboarding", {
        method: "POST",
        body: JSON.stringify({ handle: "GentleRain", age18: true, terms: true, privacy: true, guidelines: true }),
      }),
    );
    expect(ok.status).toBe(200);
    expect(state.insertedProfiles[0]?.normalized_handle).toBe("gentlerain");
    expect(state.insertedConsents.map((c) => c.policy_type)).toEqual([
      "terms",
      "privacy",
      "community_guidelines",
      "age_18_plus",
    ]);
  });

  it("enforces session, verification, active status, onboarding, and RBAC on requireUser/requireRole", async () => {
    await expect(requireUser()).rejects.toThrow("REDIRECT:/sign-in");

    state.user = { id: "u1", email: "u1@example.com", email_confirmed_at: null };
    await expect(requireUser()).rejects.toThrow("REDIRECT:/verify-email");

    state.user.email_confirmed_at = "2026-12-13T00:00:00Z";
    state.accessRow = { id: "acc-1", user_id: "u1", role: "member", account_status: "suspended" };
    await expect(requireUser()).rejects.toThrow("REDIRECT:/sign-in?error=unavailable");

    state.accessRow.account_status = "active";
    await expect(requireUser()).rejects.toThrow("REDIRECT:/onboarding");

    state.profileRow = {
      id: "p1",
      user_id: "u1",
      handle: "GentleRain",
      normalized_handle: "gentlerain",
      onboarding_completed: true,
    };
    await expect(requireRole(["admin"])).rejects.toThrow("Forbidden");

    const current = await requireRole(["member", "admin"]);
    expect(current.profile.handle).toBe("GentleRain");
  });
});
