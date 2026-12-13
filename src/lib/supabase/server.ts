import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { getRuntimeEnv } from "@/lib/runtime-env";
import { getRequestOrigin } from "./origin";

export function getSupabaseConfig() {
  const url = getRuntimeEnv("SUPABASE_URL")?.trim();
  const anonKey = getRuntimeEnv("SUPABASE_ANON_KEY")?.trim();
  return { url, anonKey };
}

export function hasSupabaseConfig(): boolean {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function buildCookieOptions(options: CookieOptions, isHttps: boolean): CookieOptions & { partitioned?: boolean } {
  return {
    ...options,
    path: options.path ?? "/",
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    ...(isHttps ? { partitioned: true } : {}),
  };
}

/** Server Component / Server Action Supabase client using next/headers cookies(). */
export async function createSupabaseServerClient() {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) {
    throw new Error("Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.");
  }

  const cookieStore = await cookies();
  const hdrs = await headers();
  const proto = hdrs.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const isHttps = proto === "https" || process.env.NODE_ENV === "production";

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, buildCookieOptions(options, isHttps));
          }
        } catch {
          // Server Components cannot mutate cookies; Route Handlers commit cookie updates.
        }
      },
    },
  });
}

/** Route Handler Supabase client that captures cookie mutations and applies them to any NextResponse. */
export async function createSupabaseRouteClient(request: Request) {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) {
    throw new Error("Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.");
  }

  const cookieStore = await cookies();
  const origin = getRequestOrigin(request);
  const isHttps = origin.startsWith("https://");
  const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        for (const item of cookiesToSet) {
          pendingCookies.push(item);
          try {
            cookieStore.set(item.name, item.value, buildCookieOptions(item.options, isHttps));
          } catch {
            // Will still be applied via applyCookies(response)
          }
        }
      },
    },
  });

  function applyCookies<T extends NextResponse>(response: T): T {
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, buildCookieOptions(options, isHttps));
    }
    return response;
  }

  return { supabase, applyCookies, origin };
}
