import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { getRuntimeEnv } from "@/lib/runtime-env";

type Db = NodePgDatabase<typeof schema>;
const globalForDb = globalThis as typeof globalThis & { __kalmaDb?: Db };

/** Per-request scope key; undefined in standard Node.js runtime. */
export function requestKey(): object | undefined {
  return undefined;
}

function connectionString(): string | undefined {
  return getRuntimeEnv("DATABASE_URL");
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
  try {
    return drizzle(
      new Pool({
        connectionString: url,
        max: 5,
        idleTimeoutMillis: 5_000,
        connectionTimeoutMillis: 10_000,
      }),
      { schema }
    );
  } catch {
    return createMockDb();
  }
}

export function getDb(): Db {
  return (globalForDb.__kalmaDb ??= createDb());
}

/** `import { db } from "@/db"` remains supported; connection is lazy. */
export const db: Db = new Proxy({} as Db, {
  get(_target, property) {
    const instance = getDb();
    const value = Reflect.get(instance, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
