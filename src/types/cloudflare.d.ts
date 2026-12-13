/// <reference types="@cloudflare/workers-types" />

declare global {
  interface CloudflareEnv {
    HYPERDRIVE?: Hyperdrive;
    SUPABASE_URL?: string;
    SUPABASE_ANON_KEY?: string;
  }
}

export {};
