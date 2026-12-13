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
  if (!(await allowRateLimit(`auth-signin:${requestAddress(request)}`, 10, 300))) {
    return NextResponse.json({ message: "Too many sign-in attempts. Please wait a few minutes." }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ message: "Invalid sign-in request." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || !password) {
    return NextResponse.json({ message: "Enter your email address and password." }, { status: 400 });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.user) {
      if (error?.message.toLowerCase().includes("email not confirmed")) {
        return applyCookies(
          NextResponse.json({ message: "Please verify your email address before signing in." }, { status: 403 }),
        );
      }
      return applyCookies(
        NextResponse.json({ message: "Invalid email or password." }, { status: 401 }),
      );
    }

    // Ensure default user_access exists and block suspended accounts
    const { data: existingAccess } = await supabase
      .from("user_access")
      .select("account_status")
      .eq("user_id", data.user.id)
      .maybeSingle();

    if (!existingAccess) {
      await supabase
        .from("user_access")
        .upsert(
          { user_id: data.user.id, role: "member", account_status: "active" },
          { onConflict: "user_id", ignoreDuplicates: true },
        );
    } else if (existingAccess.account_status !== "active") {
      await supabase.auth.signOut();
      return applyCookies(
        NextResponse.json({ message: "This account is currently unavailable." }, { status: 403 }),
      );
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarding_completed")
      .eq("user_id", data.user.id)
      .maybeSingle();

    return applyCookies(
      NextResponse.json({
        ok: true,
        redirectTo: profile?.onboarding_completed ? "/home" : "/onboarding",
      }),
    );
  } catch {
    return NextResponse.json({ message: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
}
