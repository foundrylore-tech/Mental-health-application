import { NextResponse } from "next/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE, requestAddress } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

function jsonNoStore(body: unknown, init?: ResponseInit) {
  const res = NextResponse.json(body, init);
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ message: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return jsonNoStore({ message: "Authentication is not configured." }, { status: 503 });
  }
  const rl = await checkRateLimit(`auth-reset:${requestAddress(request)}`, 3, 3600);
  if (rl.unavailable) {
    return jsonNoStore({ message: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
  if (rl.limited) {
    return jsonNoStore({ message: "Too many reset requests. Please wait before trying again." }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ message: "Invalid request." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254) {
    return jsonNoStore({ message: "Enter your email address." }, { status: 400 });
  }

  try {
    const { supabase, applyCookies, origin } = await createSupabaseRouteClient(request);
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${origin}/auth/callback?next=/reset-password`,
    });
    // Always return generic success to avoid email enumeration
    const res = applyCookies(jsonNoStore({ ok: true }));
    res.headers.set("Cache-Control", "private, no-store, max-age=0");
    return res;
  } catch {
    return jsonNoStore({ message: "Could not process password reset right now." }, { status: 503 });
  }
}
