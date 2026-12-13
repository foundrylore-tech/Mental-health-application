import { NextResponse } from "next/server";
import { allowRateLimit, requestAddress } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ message: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ message: "Authentication is not configured." }, { status: 503 });
  }
  if (!(await allowRateLimit(`auth-reset:${requestAddress(request)}`, 3, 3600))) {
    return NextResponse.json({ message: "Too many reset requests. Please wait before trying again." }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ message: "Invalid request." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email) {
    return NextResponse.json({ message: "Enter your email address." }, { status: 400 });
  }

  try {
    const { supabase, applyCookies, origin } = await createSupabaseRouteClient(request);
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${origin}/auth/callback?next=/reset-password`,
    });
    // Always return generic success to avoid email enumeration
    return applyCookies(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json({ message: "Could not process password reset right now." }, { status: 503 });
  }
}
