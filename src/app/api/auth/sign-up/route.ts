import { NextResponse } from "next/server";
import { allowRateLimit, requestAddress } from "@/lib/rate-limit";
import { getRuntimeEnv } from "@/lib/runtime-env";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ message: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ message: "Authentication is not configured." }, { status: 503 });
  }
  if (getRuntimeEnv("AUTH_SIGNUP_ENABLED") === "false") {
    return NextResponse.json({ message: "Registration is currently closed." }, { status: 403 });
  }
  if (!(await allowRateLimit(`auth-signup:${requestAddress(request)}`, 5, 3600))) {
    return NextResponse.json({ message: "Too many registration attempts. Please wait before trying again." }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ message: "Invalid registration request." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const ageConfirmed = body.age18 === true || body.age18 === "true";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ message: "Enter a valid email address." }, { status: 400 });
  }
  if (password.length < 12) {
    return NextResponse.json({ message: "Use at least 12 characters for your password." }, { status: 400 });
  }
  if (!ageConfirmed) {
    return NextResponse.json({ message: "You must confirm you are at least 18 to register." }, { status: 400 });
  }

  try {
    const { supabase, applyCookies, origin } = await createSupabaseRouteClient(request);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${origin}/auth/callback?next=/onboarding`,
      },
    });

    if (error) {
      return applyCookies(
        NextResponse.json(
          { message: "We couldn't create your account right now. Please check your details and try again." },
          { status: 400 },
        ),
      );
    }

    if (data.session && data.user) {
      await supabase
        .from("user_access")
        .upsert(
          { user_id: data.user.id, role: "member", account_status: "active" },
          { onConflict: "user_id", ignoreDuplicates: true },
        );
    }

    return applyCookies(
      NextResponse.json({
        ok: true,
        needsVerification: !data.session,
      }),
    );
  } catch {
    return NextResponse.json({ message: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
}
