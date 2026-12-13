/// <reference types="@cloudflare/workers-types" />

declare global {
  interface CloudflareEnv {
    HYPERDRIVE?: Hyperdrive;
  }
}

export {};
