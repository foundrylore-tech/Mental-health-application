import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as schema from "./schema";
import { getHyperdriveConnectionString, getRuntimeEnv } from "@/lib/runtime-env";

type Db = NodePgDatabase<typeof schema>;
const globalForDb = globalThis as typeof globalThis & { __kalmaDb?: Db };
const perRequest = new WeakMap<object, Db>();

/** Per-request scope key; undefined when running outside a Cloudflare Worker. */
export function requestKey(): object | undefined {
  try { return getCloudflareContext().ctx as unknown as object; }
  catch { return undefined; }
}

function connectionString(): string | undefined {
  // On Workers this requires HYPERDRIVE and intentionally fails closed if its binding is missing.
  return getHyperdriveConnectionString() ?? getRuntimeEnv("DATABASE_URL");
}

export function hasDatabaseConfig(): boolean { return Boolean(connectionString()); }

function createDb(): Db {
  const url = connectionString();
  if (!url) throw new Error("No database configured. Bind Hyperdrive as HYPERDRIVE on Cloudflare or set DATABASE_URL locally.");
  return drizzle(new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 10_000 }), { schema });
}

export function getDb(): Db {
  const key = requestKey();
  if (!key) return (globalForDb.__kalmaDb ??= createDb());
  let db = perRequest.get(key);
  if (!db) { db = createDb(); perRequest.set(key, db); }
  return db;
}

/** `import { db } from "@/db"` remains supported; connection is request-lazy. */
export const db: Db = new Proxy({} as Db, {
  get(_target, property) {
    const instance = getDb();
    const value = Reflect.get(instance, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
