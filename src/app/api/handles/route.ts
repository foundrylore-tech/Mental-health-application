import { NextResponse } from "next/server";
import { normalizeHandle, validHandle } from "@/lib/handles";
import { allowRateLimit, requestAddress } from "@/lib/rate-limit";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export async function GET(request: Request) {
  if (!(await allowRateLimit(`handle:${requestAddress(request)}`, 30, 60))) {
    return NextResponse.json({ error: "Too many checks. Please wait a minute." }, { status: 429 });
  }

  const handle = new URL(request.url).searchParams.get("handle") ?? "";
  if (!validHandle(handle)) {
    return NextResponse.json(
      { available: false, error: "Use 3–20 letters, numbers or underscores; begin with a letter." },
      { status: 400 },
    );
  }

  if (!hasSupabaseConfig()) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }

  try {
    const { supabase } = await createSupabaseRouteClient(request);
    const { data, error } = await supabase.rpc("is_handle_available", {
      candidate: normalizeHandle(handle),
    });

    if (error) {
      return NextResponse.json({ error: "Could not check handle availability right now." }, { status: 500 });
    }

    return NextResponse.json({ available: Boolean(data) });
  } catch {
    return NextResponse.json({ error: "Could not check handle availability right now." }, { status: 500 });
  }
}
