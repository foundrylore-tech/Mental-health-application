import { getRuntimeEnv } from "@/lib/runtime-env";

const SAFE_HOST_RE = /^[a-zA-Z0-9.-]+(:\d+)?$/;

/**
 * Derive the current app origin from proxy headers or request URL,
 * validating the host to prevent Host-header injection in auth redirectTo URLs.
 */
export function getRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : url.protocol.replace(":", "");

  if (host && SAFE_HOST_RE.test(host)) {
    return `${proto}://${host}`;
  }
  const configured = getRuntimeEnv("NEXT_PUBLIC_SITE_URL");
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through
    }
  }
  return url.origin;
}

/** Verify same-origin on mutating cookie-authenticated endpoints when Origin / Sec-Fetch-Site is sent. */
export function verifySameOrigin(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true;

  try {
    const originUrl = new URL(origin);
    const expectedOrigin = new URL(getRequestOrigin(request));
    return originUrl.host === expectedOrigin.host && originUrl.protocol === expectedOrigin.protocol;
  } catch {
    return false;
  }
}

/** Restrict post-auth redirects to internal relative paths only (blocks open redirects). */
export function safeRedirectPath(raw: string | null | undefined, fallback = "/home"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost" || !parsed.pathname.startsWith("/")) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
