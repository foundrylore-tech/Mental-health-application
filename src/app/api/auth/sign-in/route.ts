import { createHash } from "node:crypto";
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

function withNoStore<T extends NextResponse>(res: T): T {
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
  const ipRate = await checkRateLimit(`auth-signin:${requestAddress(request)}`, 10, 300);
  if (ipRate.unavailable) {
    return jsonNoStore({ message: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
  if (ipRate.limited) {
    return jsonNoStore({ message: "Too many sign-in attempts. Please wait a few minutes." }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ message: "Invalid sign-in request." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || !password || email.length > 254 || password.length > 512) {
    return jsonNoStore({ message: "Enter your email address and password." }, { status: 400 });
  }

  const emailDigest = createHash("sha256").update(email).digest("hex").slice(0, 32);
  const acctRate = await checkRateLimit(`auth-signin-acct:${emailDigest}`, 10, 900);
  if (acctRate.unavailable) {
    return jsonNoStore({ message: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
  if (acctRate.limited) {
    return jsonNoStore({ message: "Too many sign-in attempts. Please wait a few minutes." }, { status: 429 });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.user) {
      if (error?.message.toLowerCase().includes("email not confirmed")) {
        return withNoStore(
          applyCookies(
            jsonNoStore({ message: "Please verify your email address before signing in." }, { status: 403 }),
          ),
        );
      }
      return withNoStore(
        applyCookies(
          jsonNoStore({ message: "Invalid email or password." }, { status: 401 }),
        ),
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
      return withNoStore(
        applyCookies(
          jsonNoStore({ message: "This account is currently unavailable." }, { status: 403 }),
        ),
      );
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarding_completed")
      .eq("user_id", data.user.id)
      .maybeSingle();

    return withNoStore(
      applyCookies(
        jsonNoStore({
          ok: true,
          redirectTo: profile?.onboarding_completed ? "/home" : "/onboarding",
        }),
      ),
    );
  } catch {
    return jsonNoStore({ message: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
}
