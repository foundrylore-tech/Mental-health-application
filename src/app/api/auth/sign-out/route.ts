import { NextResponse } from "next/server";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ message: "Invalid request origin." }, { status: 403 });
  }
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ ok: true });
  }

  try {
    const { supabase, applyCookies } = await createSupabaseRouteClient(request);
    await supabase.auth.signOut();
    return applyCookies(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json({ ok: true });
  }
}
