import { NextResponse } from "next/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE, requestAddress } from "@/lib/rate-limit";
import { getRuntimeEnv } from "@/lib/runtime-env";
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
  if (getRuntimeEnv("AUTH_SIGNUP_ENABLED")?.trim().toLowerCase() !== "true") {
    return jsonNoStore({ message: "Registration is currently closed." }, { status: 403 });
  }
  const rl = await checkRateLimit(`auth-signup:${requestAddress(request)}`, 5, 3600);
  if (rl.unavailable) {
    return jsonNoStore({ message: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
  if (rl.limited) {
    return jsonNoStore({ message: "Too many registration attempts. Please wait before trying again." }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ message: "Invalid registration request." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const ageConfirmed = body.age18 === true || body.age18 === "true";

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonNoStore({ message: "Enter a valid email address." }, { status: 400 });
  }
  if (password.length < 12 || password.length > 512) {
    return jsonNoStore({ message: "Use 12 to 512 characters for your password." }, { status: 400 });
  }
  if (!ageConfirmed) {
    return jsonNoStore({ message: "You must confirm you are at least 18 to register." }, { status: 400 });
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
      return withNoStore(
        applyCookies(
          jsonNoStore(
            { message: "We couldn't create your account right now. Please check your details and try again." },
            { status: 400 },
          ),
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

    return withNoStore(
      applyCookies(
        jsonNoStore({
          ok: true,
          needsVerification: !data.session,
        }),
      ),
    );
  } catch {
    return jsonNoStore({ message: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
}
