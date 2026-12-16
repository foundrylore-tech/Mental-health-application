import { NextResponse } from "next/server";
import { normalizeHandle, validHandle } from "@/lib/handles";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);
    const { data: userData, error: authError } = await supabase.auth.getUser();
    const user = userData?.user;

    if (authError || !user || !user.email_confirmed_at) {
      return applyCookies(NextResponse.json({ error: "Verify your email before continuing." }, { status: 401 }));
    }

    const rl = await checkRateLimit(`onboarding:${user.id}`, 8, 3600);
    if (rl.unavailable) {
      return applyCookies(NextResponse.json({ error: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 }));
    }
    if (rl.limited) {
      return applyCookies(NextResponse.json({ error: "Too many attempts. Please wait before trying again." }, { status: 429 }));
    }

    const handle = typeof body.handle === "string" ? body.handle.trim() : "";
    if (body.age18 !== true || body.terms !== true || body.privacy !== true || body.guidelines !== true) {
      return applyCookies(
        NextResponse.json({ error: "Confirm the age requirement and accept each required policy." }, { status: 400 }),
      );
    }
    if (!validHandle(handle)) {
      return applyCookies(
        NextResponse.json({ error: "Choose a valid handle (3–20 letters, numbers or underscores)." }, { status: 400 }),
      );
    }

    const normalizedHandle = normalizeHandle(handle);

    const { data: available, error: rpcError } = await supabase.rpc("is_handle_available", {
      candidate: normalizedHandle,
    });
    if (rpcError) {
      return applyCookies(NextResponse.json({ error: "Unable to verify handle availability." }, { status: 500 }));
    }
    if (!available) {
      return applyCookies(NextResponse.json({ error: "That handle is unavailable." }, { status: 409 }));
    }

    // Ensure member/active user_access row exists (enforced by RLS insert policy)
    const { error: accessError } = await supabase
      .from("user_access")
      .upsert(
        { user_id: user.id, role: "member", account_status: "active" },
        { onConflict: "user_id", ignoreDuplicates: true },
      );

    if (accessError) {
      return applyCookies(NextResponse.json({ error: "Unable to initialize account access." }, { status: 500 }));
    }

    const { error: profileError } = await supabase.from("profiles").insert({
      user_id: user.id,
      handle,
      normalized_handle: normalizedHandle,
      onboarding_completed: true,
    });

    if (profileError) {
      const status = profileError.code === "23505" ? 409 : 400;
      const msg = profileError.code === "23505" ? "That handle is unavailable." : "Unable to save onboarding.";
      return applyCookies(NextResponse.json({ error: msg }, { status }));
    }

    const consents = (["terms", "privacy", "community_guidelines", "age_18_plus"] as const).map((policyType) => ({
      user_id: user.id,
      policy_type: policyType,
      policy_version: "draft-2026-12-12",
    }));

    const { error: consentError } = await supabase.from("user_consents").insert(consents);
    if (consentError) {
      return applyCookies(NextResponse.json({ error: "Unable to record consent acceptances." }, { status: 500 }));
    }

    return applyCookies(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json({ error: "Unable to save onboarding." }, { status: 500 });
  }
}
