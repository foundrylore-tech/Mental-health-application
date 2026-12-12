/**
 * Schema entry point.
 *
 * Phase 2 intentionally defines NO domain tables — each table is introduced in
 * the phase that implements its feature (auth in Phase 3, and so on).
 *
 * Organise future schemas as modules and re-export them here, e.g.:
 *
 *   export * from "./modules/auth";
 *   export * from "./modules/community";
 *
 * drizzle.config.ts points at this file, so anything exported here is picked up
 * by `drizzle-kit generate`.
 */
export {};
