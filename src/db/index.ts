import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { getHyperdriveConnectionString, getRuntimeEnv } from "@/lib/runtime-env";

/**
 * Lazy database access.
 *
 * Nothing connects (or even reads DATABASE_URL) until the first query, so
 * static pages — landing, support, legal — and `next build` work without a
 * configured database. Only code that actually queries needs PostgreSQL.
 */
type Db = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as typeof globalThis & {
  __kalmaPool?: Pool;
  __kalmaDb?: Db;
};

export function getPool(): Pool {
  if (globalForDb.__kalmaPool) return globalForDb.__kalmaPool;

  // On Cloudflare Workers, the Hyperdrive binding is the supported DB connection.
  // DATABASE_URL remains the local Node.js fallback; never use it to bypass a missing Worker binding.
  const hyperdriveConnectionString = getHyperdriveConnectionString();
  const connectionString = hyperdriveConnectionString ?? getRuntimeEnv("DATABASE_URL");
  if (!connectionString) {
    throw new Error("Database connection is unavailable. Configure the HYPERDRIVE binding on Cloudflare or DATABASE_URL for local development.");
  }

  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 10_000 });
  globalForDb.__kalmaPool = pool;
  return pool;
}

export function getDb(): Db {
  if (!globalForDb.__kalmaDb) {
    globalForDb.__kalmaDb = drizzle(getPool(), { schema });
  }
  return globalForDb.__kalmaDb;
}

/** `import { db } from "@/db"` keeps working; the connection is created on first use. */
export const db: Db = new Proxy({} as Db, {
  get(_target, property) {
    const instance = getDb();
    const value = Reflect.get(instance, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
