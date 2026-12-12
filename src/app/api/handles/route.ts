import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { profiles } from "@/db/schema";
import { normalizeHandle, validHandle } from "@/lib/handles";
import { allowRateLimit, requestAddress } from "@/lib/rate-limit";
export async function GET(request: Request) { if (!await allowRateLimit(`handle:${requestAddress(request)}`, 30, 60)) return NextResponse.json({ error: "Too many checks. Please wait a minute." }, { status: 429 }); const handle = new URL(request.url).searchParams.get("handle") ?? ""; if (!validHandle(handle)) return NextResponse.json({ available: false, error: "Use 3–20 letters, numbers or underscores; begin with a letter." }, { status: 400 }); const [existing] = await getDb().select({ id: profiles.id }).from(profiles).where(eq(profiles.normalizedHandle, normalizeHandle(handle))).limit(1); return NextResponse.json({ available: !existing }); }
