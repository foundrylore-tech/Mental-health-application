import { createSupabaseServerClient, hasSupabaseConfig } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!hasSupabaseConfig()) {
    return Response.json({ ok: false, error: "Supabase not configured" }, { status: 503 });
  }
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("is_handle_available", { candidate: "healthcheck_probe" });
    if (error) {
      return Response.json({ ok: false }, { status: 500 });
    }
    return Response.json({ ok: true });
  } catch (error) {
    console.error("[health]", error instanceof Error ? error.message : error);
    return Response.json({ ok: false }, { status: 500 });
  }
}
