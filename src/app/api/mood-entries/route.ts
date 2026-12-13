import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte } from "drizzle-orm";
import { auth } from "@/lib/auth/server";
import { getDb } from "@/db";
import { moodEntries, moodValues, profiles, userAccess, type MoodValue } from "@/db/schema";
import { allowRateLimit } from "@/lib/rate-limit";

async function owner() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { error: NextResponse.json({ error: "Authentication required." }, { status: 401 }) };
  if (!session.user.emailVerified) return { error: NextResponse.json({ error: "Verified email required." }, { status: 403 }) };
  const db = getDb();
  const [access] = await db.select().from(userAccess).where(eq(userAccess.userId, session.user.id)).limit(1);
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, session.user.id)).limit(1);
  if (!access || access.accountStatus !== "active") return { error: NextResponse.json({ error: "Account unavailable." }, { status: 403 }) };
  if (!profile?.onboardingCompleted) return { error: NextResponse.json({ error: "Complete onboarding first." }, { status: 403 }) };
  return { id: session.user.id };
}
const validMood = (v: unknown): v is MoodValue => typeof v === "string" && (moodValues as readonly string[]).includes(v);
const fail = () => NextResponse.json({ error: "Unable to complete this request." }, { status: 500 });
export async function GET(request: Request) {
  try {
    const me = await owner(); if ("error" in me) return me.error;
    const url = new URL(request.url); const days = Number(url.searchParams.get("days") || 30); const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50))); const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    if (![7, 30, 90].includes(days) || !Number.isInteger(limit) || !Number.isInteger(offset)) return NextResponse.json({ error: "Invalid history range or pagination." }, { status: 400 });
    const since = new Date(Date.now() - days * 86400000);
    const entries = await getDb().select().from(moodEntries).where(and(eq(moodEntries.userId, me.id), gte(moodEntries.createdAt, since))).orderBy(desc(moodEntries.createdAt)).limit(limit).offset(offset);
    return NextResponse.json({ entries });
  } catch { return fail(); }
}
export async function POST(request: Request) {
  try {
    const me = await owner(); if ("error" in me) return me.error;
    if (!await allowRateLimit(`mood:${me.id}`, 40, 3600)) return NextResponse.json({ error: "Please wait before checking in again." }, { status: 429 });
    let body: unknown; try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
    if (!body || typeof body !== "object" || !validMood((body as { mood?: unknown }).mood) || Object.keys(body).some(k => k !== "mood")) return NextResponse.json({ error: "Choose a valid mood." }, { status: 400 });
    const [entry] = await getDb().insert(moodEntries).values({ id: randomUUID(), userId: me.id, mood: (body as { mood: MoodValue }).mood }).returning();
    return NextResponse.json({ entry }, { status: 201 });
  } catch { return fail(); }
}
export async function PATCH(request: Request) {
  try {
    const me = await owner(); if ("error" in me) return me.error;
    let body: unknown; try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
    const b = body as { id?: unknown; mood?: unknown };
    if (!b || typeof b !== "object" || typeof b.id !== "string" || !validMood(b.mood) || Object.keys(b).some(k => !["id", "mood"].includes(k))) return NextResponse.json({ error: "Invalid entry or mood." }, { status: 400 });
    const [entry] = await getDb().update(moodEntries).set({ mood: b.mood, updatedAt: new Date() }).where(and(eq(moodEntries.id, b.id), eq(moodEntries.userId, me.id))).returning();
    return entry ? NextResponse.json({ entry }) : NextResponse.json({ error: "Entry not found." }, { status: 404 });
  } catch { return fail(); }
}
export async function DELETE(request: Request) {
  try {
    const me = await owner(); if ("error" in me) return me.error;
    const id = new URL(request.url).searchParams.get("id"); if (!id) return NextResponse.json({ error: "Entry id required." }, { status: 400 });
    const rows = await getDb().delete(moodEntries).where(and(eq(moodEntries.id, id), eq(moodEntries.userId, me.id))).returning({ id: moodEntries.id });
    return rows.length ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Entry not found." }, { status: 404 });
  } catch { return fail(); }
}
