import { createServerClient } from "@supabase/ssr";
import { describe, expect, it, vi } from "vitest";
import {
  InMemoryCookieJar,
  KNOWN_PRODUCTION_HOST,
  redactForAssertion,
  safeFetchStaging,
  validateStagingTargetConfig,
} from "./staging-harness";

function makeBaseEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    CONFIRM_DISPOSABLE_STAGING: "YES",
    STAGING_BASE_URL: "https://kalma-staging.example.workers.dev",
    STAGING_ALLOWED_HOST: "kalma-staging.example.workers.dev",
    STAGING_SUPABASE_URL: "https://abcdefghij123456.supabase.co",
    STAGING_ALLOWED_SUPABASE_REF: "abcdefghij123456",
    STAGING_SUPABASE_ANON_KEY: "staging-anon-key-example",
    STAGING_USER_A_EMAIL: "synthetic-a@example.com",
    STAGING_USER_A_PASSWORD: "SyntheticPasswordA123!",
    STAGING_USER_B_EMAIL: "synthetic-b@example.com",
    STAGING_USER_B_PASSWORD: "SyntheticPasswordB123!",
    ...overrides,
  };
}

describe("Phase 12.1 — Staging harness safety validation, SSR cookies, and redaction", () => {
  it("defaults cleanly to NOT RUN when completely unconfigured", () => {
    const res = validateStagingTargetConfig({});
    expect(res.status).toBe("not_run");
    if (res.status === "not_run") {
      expect(res.reason).toContain("NOT RUN");
    }
  });

  it("rejects ambiguous confirmations, production hosts/refs, unallowlisted hosts, non-HTTPS URLs, and duplicate users", () => {
    // Ambiguous confirmation when staging variables are set
    expect(validateStagingTargetConfig(makeBaseEnv({ CONFIRM_DISPOSABLE_STAGING: "true" })).status).toBe("rejected");
    expect(validateStagingTargetConfig(makeBaseEnv({ CONFIRM_DISPOSABLE_STAGING: "NO" })).status).toBe("rejected");

    // Production host & allowlist strictly rejected
    const prodHost = validateStagingTargetConfig(
      makeBaseEnv({
        STAGING_BASE_URL: `https://${KNOWN_PRODUCTION_HOST}`,
        STAGING_ALLOWED_HOST: KNOWN_PRODUCTION_HOST,
      }),
    );
    expect(prodHost.status).toBe("rejected");

    // Unallowlisted or mismatched host rejected
    expect(
      validateStagingTargetConfig(makeBaseEnv({ STAGING_ALLOWED_HOST: "other-staging.workers.dev" })).status,
    ).toBe("rejected");
    expect(validateStagingTargetConfig(makeBaseEnv({ STAGING_ALLOWED_HOST: "*.workers.dev" })).status).toBe("rejected");

    // Non-HTTPS, embedded credentials, path/query/hash, and localhost rejected
    expect(
      validateStagingTargetConfig(makeBaseEnv({ STAGING_BASE_URL: "http://kalma-staging.example.workers.dev" })).status,
    ).toBe("rejected");
    expect(
      validateStagingTargetConfig(
        makeBaseEnv({ STAGING_BASE_URL: "https://user:pass@kalma-staging.example.workers.dev" }),
      ).status,
    ).toBe("rejected");
    expect(
      validateStagingTargetConfig(
        makeBaseEnv({ STAGING_BASE_URL: "https://kalma-staging.example.workers.dev/path" }),
      ).status,
    ).toBe("rejected");
    expect(
      validateStagingTargetConfig(
        makeBaseEnv({ STAGING_BASE_URL: "https://localhost", STAGING_ALLOWED_HOST: "localhost" }),
      ).status,
    ).toBe("rejected");

    // Mismatched or forbidden Supabase project ref rejected
    expect(
      validateStagingTargetConfig(makeBaseEnv({ STAGING_ALLOWED_SUPABASE_REF: "wrongref123456" })).status,
    ).toBe("rejected");
    expect(
      validateStagingTargetConfig(
        makeBaseEnv({ STAGING_FORBIDDEN_PROD_REF: "abcdefghij123456" }),
      ).status,
    ).toBe("rejected");

    // Identical user emails rejected (case-insensitive)
    expect(
      validateStagingTargetConfig(makeBaseEnv({ STAGING_USER_B_EMAIL: "SYNTHETIC-A@example.com" })).status,
    ).toBe("rejected");

    // Valid disposable staging target succeeds
    const valid = validateStagingTargetConfig(makeBaseEnv());
    expect(valid.status).toBe("ready");
  });

  it("handles chunked base64- cookies and Set-Cookie refresh/deletion with real @supabase/ssr", async () => {
    const jar = new InMemoryCookieJar();
    const userStubFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: "11111111-1111-4111-8111-111111111111",
          aud: "authenticated",
          role: "authenticated",
          email: "synthetic-a@example.com",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const ssr = createServerClient("https://abcdefghij123456.supabase.co", "staging-anon-key", {
      cookies: jar.asSsrAdapter(),
      global: { fetch: userStubFetch },
    });

    // Large valid JWT payload (> 3180 bytes) forces @supabase/ssr to write base64- chunked .0/.1 cookies
    const largeClaim = "x".repeat(4200);
    const b64u = (obj: unknown) => Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
    const accessToken = `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({
      sub: "11111111-1111-4111-8111-111111111111",
      aud: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
      pad: largeClaim,
    })}.${Buffer.from("sig", "utf8").toString("base64url")}`;

    const setRes = await ssr.auth.setSession({
      access_token: accessToken,
      refresh_token: "refresh-token-value",
    });
    expect(setRes.error).toBeNull();

    const chunkNames = jar.getAll().map((c) => c.name);
    expect(chunkNames.some((n) => n.startsWith("sb-abcdefghij123456-auth-token."))).toBe(true);
    expect(jar.getAll().every((c) => c.value.startsWith("base64-") || c.name.includes("."))).toBe(true);

    // Confirm another fresh @supabase/ssr client reads the exact session back cleanly via getSession()
    const freshReader = createServerClient("https://abcdefghij123456.supabase.co", "staging-anon-key", {
      cookies: jar.asSsrAdapter(),
      global: { fetch: userStubFetch },
    });
    const { data } = await freshReader.auth.getSession();
    expect(data.session?.refresh_token).toBe("refresh-token-value");
    expect(data.session?.access_token).toBe(accessToken);

    // Verify Set-Cookie parsing handles comma-separated Expires dates, refreshes, and Max-Age=0 stale chunk cleanup
    const resJar = new InMemoryCookieJar();
    resJar.applySetCookieHeaders([
      "sb-abcdefghij123456-auth-token.0=base64-abc; Path=/; HttpOnly; SameSite=Lax; Expires=Wed, 21 Oct 2037 07:28:00 GMT",
      "sb-abcdefghij123456-auth-token.1=base64-def; Path=/; HttpOnly; SameSite=Lax",
    ]);
    expect(resJar.getAll().map((c) => c.name)).toEqual([
      "sb-abcdefghij123456-auth-token.0",
      "sb-abcdefghij123456-auth-token.1",
    ]);

    // Refresh drops .1 via Max-Age=0
    resJar.applySetCookieHeaders([
      "sb-abcdefghij123456-auth-token.0=base64-rotated; Path=/; Max-Age=3600",
      "sb-abcdefghij123456-auth-token.1=; Path=/; Max-Age=0",
    ]);
    expect(resJar.getAll()).toEqual([{ name: "sb-abcdefghij123456-auth-token.0", value: "base64-rotated" }]);
  });

  it("refuses cross-origin requests and redirect hops without forwarding cookies, and redacts secrets", async () => {
    const jar = new InMemoryCookieJar();
    jar.setAll([{ name: "sb-staging-auth-token", value: "base64-secret-cookie" }]);

    const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://evil.example/steal" } }));

    await expect(
      safeFetchStaging(
        "https://evil.example/api/journal-entries",
        { method: "GET" },
        { expectedOrigin: "https://kalma-staging.example.workers.dev", jar, fetchImpl: fetchMock },
      ),
    ).rejects.toThrow(/cross-origin/i);
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      safeFetchStaging(
        "/api/journal-entries",
        { method: "GET" },
        { expectedOrigin: "https://kalma-staging.example.workers.dev", jar, fetchImpl: fetchMock },
      ),
    ).rejects.toThrow(/redirect HTTP 302/i);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://kalma-staging.example.workers.dev/api/journal-entries",
      expect.objectContaining({ redirect: "manual" }),
    );

    const sensitiveText =
      "Error for synthetic-a@example.com with Bearer eyJhbGciOi.eyJzdWIiOi.c2ln and sb-abc-auth-token.0=base64-xyz and private canary text";
    const redacted = redactForAssertion(sensitiveText, ["synthetic-a@example.com", "private canary text"]);
    expect(redacted).not.toContain("synthetic-a@example.com");
    expect(redacted).not.toContain("private canary text");
    expect(redacted).not.toContain("eyJhbGciOi");
    expect(redacted).not.toContain("base64-xyz");
  });
});
