import { NextResponse } from "next/server";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

function jsonNoStore(body: unknown, init?: ResponseInit) {
  const res = NextResponse.json(body, init);
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore({ message: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return jsonNoStore({ message: "Unable to confirm sign out. Please try again." }, { status: 503 });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);
    const { error } = await supabase.auth.signOut();
    if (error) {
      return applyCookies(jsonNoStore({ message: "Unable to confirm sign out. Please try again." }, { status: 503 }));
    }
    const res = applyCookies(jsonNoStore({ ok: true }));
    res.headers.set("Cache-Control", "private, no-store, max-age=0");
    return res;
  } catch {
    return jsonNoStore({ message: "Unable to confirm sign out. Please try again." }, { status: 503 });
  }
}
