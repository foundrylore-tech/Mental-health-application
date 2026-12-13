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
  try {
    return getCloudflareContext().ctx as unknown as object;
  } catch {
    return undefined;
  }
}

function connectionString(): string | undefined {
  // On Workers this requires HYPERDRIVE and intentionally fails closed if its binding is missing.
  return getHyperdriveConnectionString() ?? getRuntimeEnv("DATABASE_URL");
}

export function hasDatabaseConfig(): boolean {
  return Boolean(connectionString());
}

function createMockDb(): Db {
  console.warn("[AI Studio] Database not connected — using mock");
  const noOpQuery = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d?: { data?: unknown }) => d?.data ?? {},
    update: async (d?: { data?: unknown }) => d?.data ?? {},
    delete: async () => ({}),
  };

  const makeChainable = (resolvedValue: unknown = []): unknown => {
    const target = () => {};
    const proxy: unknown = new Proxy(target, {
      get(_t, prop) {
        if (prop === "then") {
          return (onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
            Promise.resolve(resolvedValue).then(onFulfilled, onRejected);
        }
        if (prop === "catch") {
          return (onRejected?: (e: unknown) => unknown) =>
            Promise.resolve(resolvedValue).catch(onRejected);
        }
        if (prop === "finally") {
          return (onFinally?: () => void) =>
            Promise.resolve(resolvedValue).finally(onFinally);
        }
        return () => proxy;
      },
      apply() {
        return proxy;
      },
    });
    return proxy;
  };

  const mock = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "query") {
          return new Proxy({}, { get: () => noOpQuery });
        }
        if (prop === "execute") {
          return async () => ({ rows: [] });
        }
        if (prop === "transaction") {
          return async (fn: (tx: Db) => Promise<unknown>) => fn(mock as unknown as Db);
        }
        return () => makeChainable([]);
      },
    }
  );
  return mock as unknown as Db;
}

function createDb(): Db {
  const url = connectionString();
  if (!url) {
    return createMockDb();
  }
  return drizzle(
    new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 10_000,
    }),
    { schema }
  );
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

/** `import { db } from "@/db"` remains supported; connection is request-lazy. */
export const db: Db = new Proxy({} as Db, {
  get(_target, property) {
    const instance = getDb();
    const value = Reflect.get(instance, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
