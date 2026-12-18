import { isAuthApiError, isAuthRetryableFetchError, isAuthSessionMissingError } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

function jsonNoStore(body: unknown, init?: ResponseInit) {
  const res = NextResponse.json(body, init);
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

const KNOWN_MISSING_SESSION_CODES = new Set([
  "session_not_found",
  "user_not_found",
  "refresh_token_not_found",
]);

function isAlreadySignedOutProviderError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if (isAuthRetryableFetchError(error)) return false;
  if (isAuthSessionMissingError(error)) return true;

  const errObj = error as { name?: unknown; code?: unknown; status?: unknown };
  if (errObj.name === "AuthSessionMissingError") return true;
  if (typeof errObj.code === "string" && KNOWN_MISSING_SESSION_CODES.has(errObj.code)) {
    return true;
  }
  if (isAuthApiError(error) && (errObj.status === 401 || errObj.status === 403 || errObj.status === 404)) {
    return typeof errObj.code === "string" && KNOWN_MISSING_SESSION_CODES.has(errObj.code);
  }
  return false;
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ message: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return jsonNoStore({ message: "Unable to confirm sign out. Please try again." }, { status: 503 });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);
    const { error } = await supabase.auth.signOut();
    if (error) {
      if (isAlreadySignedOutProviderError(error)) {
        // Session is already missing/expired on the provider; ensure local session cookies are cleared.
        await supabase.auth.signOut({ scope: "local" }).catch(() => null);
        const res = applyCookies(jsonNoStore({ ok: true }));
        res.headers.set("Cache-Control", "private, no-store, max-age=0");
        return res;
      }
      return applyCookies(jsonNoStore({ message: "Unable to confirm sign out. Please try again." }, { status: 503 }));
    }
    const res = applyCookies(jsonNoStore({ ok: true }));
    res.headers.set("Cache-Control", "private, no-store, max-age=0");
    return res;
  } catch {
    return jsonNoStore({ message: "Unable to confirm sign out. Please try again." }, { status: 503 });
  }
}

