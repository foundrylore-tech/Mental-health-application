export const KNOWN_PRODUCTION_HOST = "mental-health-application.kcom.workers.dev";

export type StagingTargetConfig = {
  baseUrl: string;
  baseOrigin: string;
  allowedHost: string;
  supabaseUrl: string;
  supabaseOrigin: string;
  allowedSupabaseRef: string;
  supabaseAnonKey: string;
  userAEmail: string;
  userAPassword: string;
  userBEmail: string;
  userBPassword: string;
};

export type StagingConfigValidationResult =
  | { status: "not_run"; reason: string }
  | { status: "rejected"; error: string }
  | { status: "ready"; config: StagingTargetConfig };

type ParsedHttpsOrigin =
  | { ok: true; origin: string; hostname: string }
  | { ok: false; error: string };

const HOSTNAME_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const SUPABASE_REF_REGEX = /^[a-z0-9]{10,40}$/;

function parseStrictHttpsOrigin(raw: string, label: string): ParsedHttpsOrigin {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: `${label} must be a valid HTTPS URL.` };
  }
  if (url.protocol !== "https:") {
    return { ok: false, error: `${label} must use https://.` };
  }
  if (url.username || url.password) {
    return { ok: false, error: `${label} must not embed credentials.` };
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    return { ok: false, error: `${label} must be a bare origin without path, query, or hash.` };
  }
  const hostname = url.hostname.toLowerCase();
  if (!HOSTNAME_REGEX.test(hostname) || hostname === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return { ok: false, error: `${label} host is not an allowed staging hostname.` };
  }
  return { ok: true, origin: url.origin, hostname };
}

export function extractSupabaseProjectRef(supabaseUrl: string): string | null {
  const parsed = parseStrictHttpsOrigin(supabaseUrl, "Supabase URL");
  if (!parsed.ok) return null;
  const parts = parsed.hostname.split(".");
  if (parts.length !== 3 || parts[1] !== "supabase" || parts[2] !== "co") {
    return null;
  }
  const ref = parts[0];
  return SUPABASE_REF_REGEX.test(ref) ? ref : null;
}

export function validateStagingTargetConfig(
  env: Record<string, string | undefined>,
): StagingConfigValidationResult {
  const rawConfirm = env.CONFIRM_DISPOSABLE_STAGING;
  const anyStagingVarProvided = [
    "STAGING_BASE_URL",
    "STAGING_ALLOWED_HOST",
    "STAGING_SUPABASE_URL",
    "STAGING_ALLOWED_SUPABASE_REF",
    "STAGING_SUPABASE_ANON_KEY",
    "STAGING_USER_A_EMAIL",
    "STAGING_USER_B_EMAIL",
  ].some((k) => Boolean(env[k]?.trim()));

  if ((rawConfirm === undefined || rawConfirm.trim() === "") && !anyStagingVarProvided) {
    return {
      status: "not_run",
      reason:
        "NOT RUN: set CONFIRM_DISPOSABLE_STAGING=YES plus explicit STAGING_ALLOWED_HOST, STAGING_ALLOWED_SUPABASE_REF, and synthetic STAGING_* credentials to verify against a disposable staging target.",
    };
  }

  if (rawConfirm !== "YES") {
    return {
      status: "rejected",
      error: "Safety abort: CONFIRM_DISPOSABLE_STAGING must be set to exact value 'YES'.",
    };
  }

  const rawBaseUrl = (env.STAGING_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const rawAllowedHost = (env.STAGING_ALLOWED_HOST ?? "").trim().toLowerCase();
  const rawSupabaseUrl = (env.STAGING_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const rawAllowedRef = (env.STAGING_ALLOWED_SUPABASE_REF ?? "").trim().toLowerCase();
  const supabaseAnonKey = (env.STAGING_SUPABASE_ANON_KEY ?? "").trim();
  const userAEmail = (env.STAGING_USER_A_EMAIL ?? "").trim();
  const userAPassword = env.STAGING_USER_A_PASSWORD ?? "";
  const userBEmail = (env.STAGING_USER_B_EMAIL ?? "").trim();
  const userBPassword = env.STAGING_USER_B_PASSWORD ?? "";

  if (
    !rawBaseUrl ||
    !rawAllowedHost ||
    !rawSupabaseUrl ||
    !rawAllowedRef ||
    !supabaseAnonKey ||
    !userAEmail ||
    !userAPassword ||
    !userBEmail ||
    !userBPassword
  ) {
    return {
      status: "rejected",
      error:
        "Safety abort: incomplete disposable staging configuration (STAGING_BASE_URL, STAGING_ALLOWED_HOST, STAGING_SUPABASE_URL, STAGING_ALLOWED_SUPABASE_REF, STAGING_SUPABASE_ANON_KEY, and two STAGING_USER_* credentials are all required).",
    };
  }

  const parsedBase = parseStrictHttpsOrigin(rawBaseUrl, "STAGING_BASE_URL");
  if (!parsedBase.ok) {
    return { status: "rejected", error: `Safety abort: ${parsedBase.error}` };
  }

  if (parsedBase.hostname === KNOWN_PRODUCTION_HOST || rawAllowedHost === KNOWN_PRODUCTION_HOST) {
    return {
      status: "rejected",
      error: "Safety abort: production host is strictly forbidden in staging verification.",
    };
  }

  if (!HOSTNAME_REGEX.test(rawAllowedHost) || parsedBase.hostname !== rawAllowedHost) {
    return {
      status: "rejected",
      error: "Safety abort: STAGING_BASE_URL hostname does not match explicit STAGING_ALLOWED_HOST allowlist.",
    };
  }

  const parsedSupabase = parseStrictHttpsOrigin(rawSupabaseUrl, "STAGING_SUPABASE_URL");
  if (!parsedSupabase.ok) {
    return { status: "rejected", error: `Safety abort: ${parsedSupabase.error}` };
  }

  const supabaseRef = extractSupabaseProjectRef(rawSupabaseUrl);
  if (!supabaseRef || !SUPABASE_REF_REGEX.test(rawAllowedRef) || supabaseRef !== rawAllowedRef) {
    return {
      status: "rejected",
      error: "Safety abort: STAGING_SUPABASE_URL must be an HTTPS <ref>.supabase.co origin matching STAGING_ALLOWED_SUPABASE_REF.",
    };
  }

  const forbiddenRefs = new Set(
    [env.STAGING_FORBIDDEN_PROD_REF, env.PRODUCTION_SUPABASE_REF]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase()),
  );
  if (forbiddenRefs.has(supabaseRef)) {
    return {
      status: "rejected",
      error: "Safety abort: STAGING_SUPABASE_URL targets a forbidden production Supabase project ref.",
    };
  }

  if (userAEmail.toLowerCase() === userBEmail.toLowerCase()) {
    return {
      status: "rejected",
      error: "Safety abort: STAGING_USER_A_EMAIL and STAGING_USER_B_EMAIL must identify two distinct synthetic accounts.",
    };
  }

  return {
    status: "ready",
    config: {
      baseUrl: parsedBase.origin,
      baseOrigin: parsedBase.origin,
      allowedHost: rawAllowedHost,
      supabaseUrl: parsedSupabase.origin,
      supabaseOrigin: parsedSupabase.origin,
      allowedSupabaseRef: rawAllowedRef,
      supabaseAnonKey,
      userAEmail,
      userAPassword,
      userBEmail,
      userBPassword,
    },
  };
}

export type CookieAdapterItem = {
  name: string;
  value: string;
};

export type CookieSetItem = {
  name: string;
  value: string;
  options?: {
    maxAge?: number;
    expires?: Date | string;
  };
};

type StoredCookie = {
  name: string;
  value: string;
  expiresAtMs?: number;
};

export function splitCombinedSetCookieHeader(header: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let inExpires = false;

  for (let i = 0; i < header.length; i += 1) {
    const ch = header[i];
    if (ch === ",") {
      if (inExpires) {
        inExpires = false;
        continue;
      }
      const next = header.slice(i + 1);
      if (/^\s*[A-Za-z0-9!#$%&'*+.^_`|~-]+=/.test(next)) {
        parts.push(header.slice(start, i).trim());
        start = i + 1;
      }
    } else if (!inExpires && header.slice(i, i + 8).toLowerCase() === "expires=") {
      inExpires = true;
    } else if (inExpires && ch === ";") {
      inExpires = false;
    }
  }

  const tail = header.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

export function extractSetCookieHeaders(headers: Headers): string[] {
  const typedHeaders = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof typedHeaders.getSetCookie === "function") {
    return typedHeaders.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? splitCombinedSetCookieHeader(single) : [];
}

export class InMemoryCookieJar {
  private readonly cookies = new Map<string, StoredCookie>();

  getAll(nowMs = Date.now()): CookieAdapterItem[] {
    const items: CookieAdapterItem[] = [];
    for (const [name, entry] of this.cookies.entries()) {
      if (entry.expiresAtMs !== undefined && entry.expiresAtMs <= nowMs) {
        this.cookies.delete(name);
        continue;
      }
      items.push({ name: entry.name, value: entry.value });
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    return items;
  }

  setAll(cookiesToSet: readonly CookieSetItem[], nowMs = Date.now()): void {
    for (const item of cookiesToSet) {
      const name = item.name.trim();
      if (!name) continue;

      let expiresAtMs: number | undefined;
      if (item.options?.maxAge !== undefined) {
        if (!Number.isFinite(item.options.maxAge) || item.options.maxAge <= 0) {
          this.cookies.delete(name);
          continue;
        }
        expiresAtMs = nowMs + item.options.maxAge * 1000;
      } else if (item.options?.expires !== undefined) {
        const parsed =
          item.options.expires instanceof Date
            ? item.options.expires.getTime()
            : Date.parse(item.options.expires);
        if (!Number.isFinite(parsed) || parsed <= nowMs) {
          this.cookies.delete(name);
          continue;
        }
        expiresAtMs = parsed;
      }

      if (item.value === "") {
        this.cookies.delete(name);
        continue;
      }

      this.cookies.set(name, { name, value: item.value, expiresAtMs });
    }
  }

  applySetCookieHeaders(rawHeaders: readonly string[], nowMs = Date.now()): void {
    const batch: CookieSetItem[] = [];

    for (const raw of rawHeaders) {
      const segments = raw.split(";").map((part) => part.trim()).filter(Boolean);
      if (segments.length === 0) continue;

      const eqIndex = segments[0].indexOf("=");
      if (eqIndex <= 0) continue;

      const name = segments[0].slice(0, eqIndex).trim();
      const value = segments[0].slice(eqIndex + 1);
      const options: NonNullable<CookieSetItem["options"]> = {};

      for (const attr of segments.slice(1)) {
        const attrEq = attr.indexOf("=");
        const attrKey = (attrEq === -1 ? attr : attr.slice(0, attrEq)).trim().toLowerCase();
        const attrVal = attrEq === -1 ? "" : attr.slice(attrEq + 1).trim();

        if (attrKey === "max-age") {
          const parsedMaxAge = Number(attrVal);
          if (Number.isFinite(parsedMaxAge)) {
            options.maxAge = parsedMaxAge;
          }
        } else if (attrKey === "expires" && attrVal) {
          options.expires = attrVal;
        }
      }

      batch.push({ name, value, options });
    }

    this.setAll(batch, nowMs);
  }

  toCookieHeader(nowMs = Date.now()): string {
    return this.getAll(nowMs)
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
  }

  asSsrAdapter() {
    return {
      getAll: () => this.getAll(),
      setAll: (cookiesToSet: CookieSetItem[]) => this.setAll(cookiesToSet),
    };
  }
}

export function redactForAssertion(input: string, sensitiveValues: readonly string[] = []): string {
  let output = input;

  const uniqueSecrets = [...new Set(sensitiveValues.filter((v) => typeof v === "string" && v.length >= 4))].sort(
    (a, b) => b.length - a.length,
  );
  for (const secret of uniqueSecrets) {
    output = output.split(secret).join("[REDACTED]");
  }

  output = output.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED_JWT]");
  output = output.replace(/\bsb-[a-z0-9-]+-auth-token(?:\.\d+)?=[^;\s]+/gi, "sb-auth-cookie=[REDACTED]");
  output = output.replace(/\bBearer\s+[A-Za-z0-9._-]+\b/gi, "Bearer [REDACTED]");
  return output;
}

export async function safeFetchStaging(
  inputUrl: string,
  init: RequestInit,
  options: {
    expectedOrigin: string;
    jar?: InMemoryCookieJar;
    fetchImpl?: typeof fetch;
    sensitiveValues?: readonly string[];
  },
): Promise<Response> {
  const targetUrl = new URL(inputUrl, options.expectedOrigin);
  if (targetUrl.origin !== options.expectedOrigin) {
    throw new Error(
      redactForAssertion(
        `Safety abort: refused cross-origin staging request to ${targetUrl.origin}.`,
        options.sensitiveValues,
      ),
    );
  }

  const headers = new Headers(init.headers);
  if (options.jar) {
    const cookieHeader = options.jar.toCookieHeader();
    if (cookieHeader && !headers.has("cookie")) {
      headers.set("cookie", cookieHeader);
    }
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const response = await fetchFn(targetUrl.toString(), {
    ...init,
    headers,
    // Never follow redirects automatically so cookies/auth headers cannot be forwarded across hops.
    redirect: "manual",
  });

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location") ?? "(no location)";
    throw new Error(
      redactForAssertion(
        `Safety abort: staging request received redirect HTTP ${response.status} (${location}); cookies are not forwarded across redirects.`,
        options.sensitiveValues,
      ),
    );
  }

  if (options.jar) {
    const setCookies = extractSetCookieHeaders(response.headers);
    if (setCookies.length > 0) {
      options.jar.applySetCookieHeaders(setCookies);
    }
  }

  return response;
}
