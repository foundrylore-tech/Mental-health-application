import { toNextJsHandler } from "better-auth/next-js";
import { NextResponse } from "next/server";
import { assertAuthRuntimeConfig, auth } from "@/lib/auth/server";
import { getRuntimeEnv } from "@/lib/runtime-env";
const handlers = toNextJsHandler(auth);
export async function GET(request: Request) { try { assertAuthRuntimeConfig(); return handlers.GET(request); } catch (error) { console.error("[auth-config]", error instanceof Error ? error.message : error); return NextResponse.json({ message: "Authentication is not configured." }, { status: 503 }); } }
export async function POST(request: Request) {
  try { assertAuthRuntimeConfig(); } catch (error) { console.error("[auth-config]", error instanceof Error ? error.message : error); return NextResponse.json({ message: "Authentication is not configured." }, { status: 503 }); }
  if (new URL(request.url).pathname.endsWith("/sign-up/email")) {
    if (getRuntimeEnv("AUTH_SIGNUP_ENABLED") !== "true") return NextResponse.json({ message: "Registration is currently closed." }, { status: 403 });
    try {
      const payload = await request.clone().json() as Record<string, unknown>;
      if (payload.age18 !== "true") return NextResponse.json({ message: "You must confirm you are at least 18 to register." }, { status: 400 });
      delete payload.age18;
      request = new Request(request.url, { method: request.method, headers: request.headers, body: JSON.stringify(payload) });
    } catch { return NextResponse.json({ message: "Invalid registration request." }, { status: 400 }); }
  }
  return handlers.POST(request);
}
