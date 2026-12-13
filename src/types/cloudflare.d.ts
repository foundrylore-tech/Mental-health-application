/// <reference types="@cloudflare/workers-types" />

declare global {
  interface CloudflareEnv {
    HYPERDRIVE?: Hyperdrive;
    SUPABASE_URL?: string;
    SUPABASE_ANON_KEY?: string;
    JOURNAL_ENCRYPTION_KEY?: string;
    JOURNAL_ENCRYPTION_KEY_VERSION?: string;
    JOURNAL_ENCRYPTION_KEYS_JSON?: string;
  }
}

export {};
