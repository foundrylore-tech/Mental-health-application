import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getRequestOrigin, safeRedirectPath } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

function noStoreRedirect(url: string | URL): NextResponse {
  const res = NextResponse.redirect(url);
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const requestOrigin = getRequestOrigin(request);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const requestedNext = safeRedirectPath(url.searchParams.get("next"), "/onboarding");

  if (!hasSupabaseConfig()) {
    return noStoreRedirect(new URL("/sign-in?error=auth-unavailable", requestOrigin));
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
      return noStoreRedirect(`${origin}/sign-in?error=auth-callback`);
    }

    if (type === "recovery" || requestedNext === "/reset-password") {
      return applyCookies(noStoreRedirect(`${origin}/reset-password`));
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
    return applyCookies(noStoreRedirect(`${origin}${destination}`));
  } catch {
    return noStoreRedirect(new URL("/sign-in?error=auth-callback", requestOrigin));
  }
}
