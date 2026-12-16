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
    return jsonNoStore({ ok: true });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);
    await supabase.auth.signOut();
    const res = applyCookies(jsonNoStore({ ok: true }));
    res.headers.set("Cache-Control", "private, no-store, max-age=0");
    return res;
  } catch {
    return jsonNoStore({ ok: true });
  }
}
