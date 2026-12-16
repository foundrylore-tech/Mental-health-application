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
  const rl = await checkRateLimit(`auth-pwd-update:${requestAddress(request)}`, 10, 900);
  if (rl.unavailable) {
    return jsonNoStore({ message: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
  if (rl.limited) {
    return jsonNoStore({ message: "Too many password reset attempts. Please wait a few minutes." }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonNoStore({ message: "Invalid request." }, { status: 400 });
  }

  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const tokenHash = typeof body.tokenHash === "string" ? body.tokenHash : "";

  if (newPassword.length < 12 || newPassword.length > 512) {
    return jsonNoStore({ message: "Use 12 to 512 characters for your new password." }, { status: 400 });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);

    if (tokenHash) {
      const { error: otpError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (otpError) {
        return withNoStore(
          applyCookies(
            jsonNoStore({ message: "Your reset link is invalid or expired. Please request a new one." }, { status: 400 }),
          ),
        );
      }
    }

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return withNoStore(
        applyCookies(
          jsonNoStore({ message: "Your password reset session has expired. Please request a new reset link." }, { status: 401 }),
        ),
      );
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return withNoStore(
        applyCookies(
          jsonNoStore({ message: "Could not update password. Please request a new reset link." }, { status: 400 }),
        ),
      );
    }

    return withNoStore(applyCookies(jsonNoStore({ ok: true })));
  } catch {
    return jsonNoStore({ message: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
}
