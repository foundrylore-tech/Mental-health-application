import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { assertAuthRuntimeConfig, auth } from "@/lib/auth/server";
import { getDb } from "@/db";
import { profiles, userConsents, userAccess } from "@/db/schema";
import { normalizeHandle, validHandle } from "@/lib/handles";
import { allowRateLimit } from "@/lib/rate-limit";
export async function POST(request: Request) {
 try { assertAuthRuntimeConfig(); } catch (error) { console.error("[auth-config]", error instanceof Error ? error.message : error); return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 }); }
 const session = await auth.api.getSession({ headers: await headers() }); if (!session?.user.emailVerified) return NextResponse.json({ error: "Verify your email before continuing." }, { status: 401 });
 if (!await allowRateLimit(`onboarding:${session.user.id}`, 8, 3600)) return NextResponse.json({ error: "Too many attempts. Please wait before trying again." }, { status: 429 });
 const body = await request.json() as Record<string, unknown>; const handle = typeof body.handle === "string" ? body.handle.trim() : "";
 if (body.age18 !== true || body.terms !== true || body.privacy !== true || body.guidelines !== true) return NextResponse.json({ error: "Confirm the age requirement and accept each required policy." }, { status: 400 });
 if (!validHandle(handle)) return NextResponse.json({ error: "Choose a valid handle (3–20 letters, numbers or underscores)." }, { status: 400 });
 const db = getDb(); const normalizedHandle = normalizeHandle(handle);
 try { await db.transaction(async tx => {
   const [existing] = await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.normalizedHandle, normalizedHandle)).limit(1); if (existing) throw new Error("That handle is unavailable.");
   const [access] = await tx.select().from(userAccess).where(eq(userAccess.userId, session.user.id)).limit(1);
   if (!access) await tx.insert(userAccess).values({ id: randomUUID(), userId: session.user.id, role: "member", accountStatus: "active" });
   await tx.insert(profiles).values({ id: randomUUID(), userId: session.user.id, handle, normalizedHandle, onboardingCompleted: true });
   await tx.insert(userConsents).values(["terms", "privacy", "community_guidelines", "age_18_plus", "disclaimer"].map(policyType => ({ id: randomUUID(), userId: session.user.id, policyType: policyType as "terms" | "privacy" | "community_guidelines" | "age_18_plus" | "disclaimer", policyVersion: "draft-2026-12-12" })));
 }); } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Unable to save onboarding." }, { status: 409 }); }
 return NextResponse.json({ ok: true });
}
