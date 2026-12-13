import { NextResponse } from "next/server";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ message: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ message: "Authentication is not configured." }, { status: 503 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ message: "Invalid request." }, { status: 400 });
  }

  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const tokenHash = typeof body.tokenHash === "string" ? body.tokenHash : "";

  if (newPassword.length < 12) {
    return NextResponse.json({ message: "Use at least 12 characters for your new password." }, { status: 400 });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);

    if (tokenHash) {
      const { error: otpError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (otpError) {
        return applyCookies(
          NextResponse.json({ message: "Your reset link is invalid or expired. Please request a new one." }, { status: 400 }),
        );
      }
    }

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return applyCookies(
        NextResponse.json({ message: "Your password reset session has expired. Please request a new reset link." }, { status: 401 }),
      );
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return applyCookies(
        NextResponse.json({ message: "Could not update password. Please request a new reset link." }, { status: 400 }),
      );
    }

    return applyCookies(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json({ message: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
}
