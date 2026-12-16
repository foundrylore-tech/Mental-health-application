import { validateAccountDeletionInput } from "@/lib/account/privacy-tools";
import { failPrivate, jsonPrivate } from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import {
  createSupabaseAdminClient,
  createSupabaseRouteClient,
  hasSupabaseConfig,
  hasSupabaseServiceRoleConfig,
  verifyAccountPasswordWithAnonClient,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return failPrivate(503, "Authentication is not configured.");
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);
    const { data: authData, error: authError } = await supabase.auth.getUser();
    const user = authData?.user;

    if (authError || !user) {
      return applyCookies(jsonPrivate({ error: "Authentication required." }, { status: 401 }));
    }
    if (!user.email_confirmed_at || !user.email) {
      return applyCookies(jsonPrivate({ error: "Verified email required." }, { status: 403 }));
    }

    const rl = await checkRateLimit(`account-delete:${user.id}`, 3, 3600);
    if (rl.unavailable) {
      return applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return applyCookies(
        jsonPrivate({ error: "Too many account deletion attempts. Please wait before trying again." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return applyCookies(jsonPrivate({ error: "Invalid JSON request." }, { status: 400 }));
    }

    const validated = validateAccountDeletionInput(body);
    if (!validated.ok) {
      return applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    if (!hasSupabaseServiceRoleConfig()) {
      return applyCookies(
        failPrivate(503, "Self-service account deletion is not enabled in this environment yet."),
      );
    }

    const passwordMatches = await verifyAccountPasswordWithAnonClient(user.email, validated.password);
    if (!passwordMatches) {
      return applyCookies(jsonPrivate({ error: "Current password is incorrect." }, { status: 401 }));
    }

    const adminClient = createSupabaseAdminClient();
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.id);
    if (deleteError) {
      console.error("[account/delete] failed to delete auth user:", deleteError.message);
      return applyCookies(failPrivate(500, "Could not delete your account right now. Please try again later."));
    }

    await supabase.auth.signOut().catch(() => {});
    const res = applyCookies(jsonPrivate({ ok: true }));
    res.headers.set("Cache-Control", "private, no-store, max-age=0");
    return res;
  } catch {
    return failPrivate(500, "Could not delete your account right now.");
  }
}
