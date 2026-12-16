import { NextResponse } from "next/server";
import { normalizeHandle, validHandle } from "@/lib/handles";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE, requestAddress } from "@/lib/rate-limit";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

function jsonHandle(body: unknown, init?: ResponseInit) {
  const res = NextResponse.json(body, init);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

export async function GET(request: Request) {
  const rl = await checkRateLimit(`handle:${requestAddress(request)}`, 30, 60);
  if (rl.unavailable) {
    return jsonHandle({ error: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
  if (rl.limited) {
    return jsonHandle({ error: "Too many checks. Please wait a minute." }, { status: 429 });
  }

  const handle = new URL(request.url).searchParams.get("handle") ?? "";
  if (!validHandle(handle)) {
    return jsonHandle(
      { available: false, error: "Use 3–20 letters, numbers or underscores; begin with a letter." },
      { status: 400 },
    );
  }

  if (!hasSupabaseConfig()) {
    return jsonHandle({ error: "Supabase is not configured." }, { status: 503 });
  }

  try {
    const { supabase } = await createSupabaseRouteClient(request);
    const { data, error } = await supabase.rpc("is_handle_available", {
      candidate: normalizeHandle(handle),
    });

    if (error) {
      return jsonHandle({ error: "Could not check handle availability right now." }, { status: 500 });
    }

    return jsonHandle({ available: Boolean(data) });
  } catch {
    return jsonHandle({ error: "Could not check handle availability right now." }, { status: 500 });
  }
}
