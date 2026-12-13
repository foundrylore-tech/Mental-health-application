import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "./server";
import { getDb } from "@/db";
import { userAccess, profiles } from "@/db/schema";
export async function getCurrentUser() {
  try {
    return await auth.api.getSession({ headers: await headers() });
  } catch {
    return null;
  }
}
export async function requireUser() {
  const session = await getCurrentUser(); if (!session) redirect("/sign-in");
  const db = getDb();
  const [access] = await db.select().from(userAccess).where(eq(userAccess.userId, session.user.id)).limit(1);
  if (!access || access.accountStatus !== "active") redirect("/sign-in?error=unavailable");
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, session.user.id)).limit(1);
  if (!session.user.emailVerified) redirect("/verify-email");
  if (!profile?.onboardingCompleted) redirect("/onboarding");
  return { user: session.user, access, profile };
}
export async function requireRole(roles: Array<"member" | "moderator" | "admin">) { const current = await requireUser(); if (!roles.includes(current.access.role)) throw new Error("Forbidden"); return current; }
export async function requireActiveAccount() { return requireUser(); }
