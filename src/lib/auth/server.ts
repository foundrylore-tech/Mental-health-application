import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb, hasDatabaseConfig, requestKey } from "@/db";
import * as schema from "@/db/schema";
import { emailTransport } from "@/lib/email";

export function assertAuthRuntimeConfig() {
  if (process.env.NODE_ENV === "production" && (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32 || !process.env.BETTER_AUTH_URL || !hasDatabaseConfig())) throw new Error("Production auth requires a 32+ character BETTER_AUTH_SECRET, BETTER_AUTH_URL, and a database (Hyperdrive binding or DATABASE_URL).");
}
function createAuth() {
 const baseURL = process.env.BETTER_AUTH_URL || "http://localhost:3000";
 return betterAuth({ appName: "Kalma", baseURL, secret: process.env.BETTER_AUTH_SECRET || "development-only-secret-change-me-32-chars", database: drizzleAdapter(getDb(), { provider: "pg", schema }), trustedOrigins: [baseURL, process.env.NEXT_PUBLIC_SITE_URL].filter((x): x is string => Boolean(x)),
  emailAndPassword: { enabled: true, requireEmailVerification: true, minPasswordLength: 12, sendResetPassword: async ({ user, url }) => emailTransport.send({ to: user.email, subject: "Reset your Kalma password", html: `<p>Use this link to reset your password:</p><p><a href="${url}">Reset password</a></p><p>If you did not request this, ignore this email.</p>` }) },
  emailVerification: { sendOnSignUp: true, sendVerificationEmail: async ({ user, url }) => emailTransport.send({ to: user.email, subject: "Verify your Kalma email", html: `<p>Please verify your email address:</p><p><a href="${url}">Verify email</a></p>` }), afterEmailVerification: async (user) => { const { randomUUID } = await import("node:crypto"); const { userAccess } = await import("@/db/modules/user-access"); await getDb().insert(userAccess).values({ id: randomUUID(), userId: user.id, role: "member", accountStatus: "active" }).onConflictDoNothing(); } },
  advanced: { useSecureCookies: process.env.NODE_ENV === "production", defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" } }, session: { expiresIn: 604800, updateAge: 86400 }, rateLimit: { enabled: true, storage: "database", window: 60, max: 20, customRules: { "/sign-up/email": { window: 3600, max: 5 }, "/sign-in/email": { window: 300, max: 10 }, "/request-password-reset": { window: 3600, max: 3 }, "/send-verification-email": { window: 3600, max: 3 } } }
 });
}
type AuthInstance = ReturnType<typeof createAuth>;
let instance: AuthInstance | undefined;
const perRequest = new WeakMap<object, AuthInstance>();
// On Cloudflare Workers the database connection belongs to one request, so the auth
// instance (which holds the db) is created per request. Elsewhere it stays a singleton.
function getAuth(): AuthInstance {
  assertAuthRuntimeConfig();
  const key = requestKey();
  if (!key) return instance ??= createAuth();
  let scoped = perRequest.get(key);
  if (!scoped) { scoped = createAuth(); perRequest.set(key, scoped); }
  return scoped;
}
export const auth = new Proxy({} as AuthInstance, { get(_target, key) { const value = Reflect.get(getAuth(), key); return typeof value === "function" ? value.bind(getAuth()) : value; } });
