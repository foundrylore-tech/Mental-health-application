import { createSupabaseServerClient, hasSupabaseConfig } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function jsonHealth(body: unknown, init?: ResponseInit) {
  return Response.json(body, {
    ...init,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      ...(init?.headers ?? {}),
    },
  });
}

export async function GET() {
  if (!hasSupabaseConfig()) {
    return jsonHealth({ ok: false, error: "Supabase not configured" }, { status: 503 });
  }
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("is_handle_available", { candidate: "healthcheck_probe" });
    if (error) {
      return jsonHealth({ ok: false }, { status: 500 });
    }
    return jsonHealth({ ok: true });
  } catch (error) {
    console.error("[health]", error instanceof Error ? error.message : error);
    return jsonHealth({ ok: false }, { status: 500 });
  }
}
