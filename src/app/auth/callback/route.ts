import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { safeRedirectPath } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const requestedNext = safeRedirectPath(url.searchParams.get("next"), "/onboarding");

  if (!hasSupabaseConfig()) {
    return NextResponse.redirect(new URL("/sign-in?error=auth-unavailable", url.origin));
  }

  try {
    const { supabase, applyCookies, origin } = await createSupabaseRouteClient(request);
    let authUserId: string | undefined;

    if (code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error && data.user) authUserId = data.user.id;
    } else if (tokenHash && type) {
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (!error && data.user) authUserId = data.user.id;
    }

    if (!authUserId) {
      return NextResponse.redirect(`${origin}/sign-in?error=auth-callback`);
    }

    if (type === "recovery" || requestedNext === "/reset-password") {
      return applyCookies(NextResponse.redirect(`${origin}/reset-password`));
    }

    await supabase
      .from("user_access")
      .upsert(
        { user_id: authUserId, role: "member", account_status: "active" },
        { onConflict: "user_id", ignoreDuplicates: true },
      );

    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarding_completed")
      .eq("user_id", authUserId)
      .maybeSingle();

    const destination = profile?.onboarding_completed ? "/home" : requestedNext;
    return applyCookies(NextResponse.redirect(`${origin}${destination}`));
  } catch {
    return NextResponse.redirect(new URL("/sign-in?error=auth-callback", request.url));
  }
}
