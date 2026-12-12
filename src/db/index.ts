import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as schema from "./schema";

/**
 * Lazy database access: nothing connects until the first query, so static pages
 * and `next build` work without a configured database.
 *
 * Connection source, in order:
 *  1. Cloudflare Hyperdrive binding `HYPERDRIVE` (production on Workers)
 *  2. `DATABASE_URL` (local development, tests, and `drizzle-kit migrate`)
 *
 * On Workers, I/O objects (connections) must not be shared between requests, so
 * each request gets its own pool; Hyperdrive does the real pooling to Postgres.
 * Outside Workers (plain Node) one process-wide instance is used, as before.
 */
type Db = NodePgDatabase<typeof schema>;
type HyperdriveBinding = { connectionString: string };

const globalForDb = globalThis as typeof globalThis & { __kalmaDb?: Db };
const perRequest = new WeakMap<object, Db>();

/** Identifies the current request on Cloudflare Workers; undefined in Node/dev/test. */
export function requestKey(): object | undefined {
  try {
    return getCloudflareContext().ctx as unknown as object;
  } catch {
    return undefined;
  }
}

function connectionString(): string | undefined {
  try {
    const env = getCloudflareContext().env as unknown as { HYPERDRIVE?: HyperdriveBinding };
    if (env.HYPERDRIVE?.connectionString) return env.HYPERDRIVE.connectionString;
  } catch {
    /* not running on Cloudflare Workers */
  }
  return process.env.DATABASE_URL;
}

export function hasDatabaseConfig(): boolean {
  return Boolean(connectionString());
}

function createDb(): Db {
  const url = connectionString();
  if (!url) {
    throw new Error(
      "No database configured. On Cloudflare bind Hyperdrive as HYPERDRIVE; locally set DATABASE_URL (see .env.example).",
    );
  }
  return drizzle(new Pool({ connectionString: url, max: 5 }), { schema });
}

export function getDb(): Db {
  const key = requestKey();
  if (!key) return (globalForDb.__kalmaDb ??= createDb());
  let db = perRequest.get(key);
  if (!db) {
    db = createDb();
    perRequest.set(key, db);
  }
  return db;
}

/** `import { db } from "@/db"` keeps working; the connection is created on first use. */
export const db: Db = new Proxy({} as Db, {
  get(_target, property) {
    const instance = getDb();
    const value = Reflect.get(instance, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
