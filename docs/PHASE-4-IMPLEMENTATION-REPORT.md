# KALMA Phase 4 — Mood check-in & personal history

## Delivered
- Added the `mood_entries` Drizzle table and generated migration `drizzle/0003_colorful_jigsaw.sql`. Mood values are constrained to `really-hard`, `low`, `okay`, `good`, and `great`; timestamps are PostgreSQL `timestamptz` defaults; user deletion cascades; composite `(user_id, created_at)` index supports private history retrieval.
- Replaced the Home preview with a persistent check-in experience, latest mood summary card on `/home`, confirmation, retry/error messaging, rapid-tap duplicate-submit prevention, a “Really hard” optional Support Center link, history entry point, gentle pause suggestion, and existing urgent-help access.
- Added `/mood` with 7/30/90-day filters, paginated history results, timestamps, an unobtrusive visual mood chart with an accessible text/list alternative, inline mood correction (`PATCH /api/mood-entries`), empty/loading/error states, and per-entry confirmation/deletion (`DELETE`).
- Added authenticated `/api/mood-entries` GET/POST/PATCH/DELETE operations. Reads and mutations are scoped by session user ID; PATCH preserves creation time. POST ignores/forbids extra client fields, and uses server-generated ID and database-generated timestamps. Multiple entries are supported.
- Corrected Phase 3 consent handling: onboarding no longer writes a `disclaimer` acceptance because the flow has no separate explicit disclaimer acceptance control. Existing consent rows and migrations are untouched; no historical consent data is rewritten or deleted. This prevents new unprovided acceptance records.

## Authorization and privacy
Each endpoint validates Better Auth session server-side, verified email, active `user_access` status, and completed profile onboarding. No client user ID is accepted. Every query scopes to the authenticated user; no public/profile/community API is involved. Mood values are not logged or sent to analytics/AI. No RLS was added: current application database access uses privileged server credentials and no verified per-user database role/session propagation exists, so SQL policies would not provide a truthful independent boundary. Protect database credentials and restrict operator access operationally.

## UX and accessibility
Warm Lantern tokens/components retained; five labeled icon choices expose `aria-pressed` selection, keyboard-capable buttons, visible focus, and comfortable mobile tap sizing (verified for 360px+ viewports without horizontal overflow). History range controls have pressed state, timestamps use `<time>`, the visual chart has `role="img"` and an accessible screen-reader list alternative, and inline edit/delete controls preserve creation timestamps. The application retains its five-item navigation. Mood is explicitly described as self-recorded information, not clinical assessment. Urgent-help messaging remains accessible.

## Migration and deployment
Migration generated with `npm run db:generate`; SQL reviewed and only adds the new table, constraint, FK, and index. It has **not been executed** against a live database from this workspace (no known development/staging `DATABASE_URL` was configured here). Do not run against production implicitly. Apply with the project's reviewed Drizzle migration workflow against a dedicated staging/development database (`npm run db:migrate` after setting that environment's `DATABASE_URL`); verify table, FK, constraint, indexes, and app operation before deployment. Deployment requires the migration to be applied before serving the feature.

## Tests actually run
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm run test`: passed (3 Vitest files, 12 tests total) — `src/app/api/mood-entries/route.test.ts` covers valid creation, invalid mood/JSON/extra fields, unauthenticated/unverified/suspended/un-onboarded gates, cross-user read/update/delete isolation, `createdAt` preservation on `PATCH`, 7/30/90-day filters, pagination, multiple same-day entries, rate limits, and DB failure handling using an in-memory mocked DB/session harness.
- `npm run build`: passed.
- Live PostgreSQL migration execution & live DB integration tests: not run (no dedicated test `DATABASE_URL` configured in this environment).

## Files created/modified
Created: `src/db/modules/mood-entries.ts`, `src/app/api/mood-entries/route.ts`, `src/app/api/mood-entries/route.test.ts`, `src/lib/auth/phase3.test.ts`, `src/app/(app)/mood/page.tsx`, `drizzle/0003_colorful_jigsaw.sql`, `vitest.config.mts`, Drizzle snapshot/journal updates, this report.
Modified: `src/db/schema.ts`, `src/components/app/mood-checkin.tsx`, `src/app/(app)/home/page.tsx`, `src/app/api/onboarding/route.ts`, `src/app/(app)/preview/home/page.tsx`, `src/lib/rate-limit.ts`, `src/components/marketing/auth-form.tsx`, `src/app/(public)/onboarding/page.tsx`, `src/app/(public)/verify-email/page.tsx`, `src/components/layout/sign-out-button.tsx`.

## Dependencies
None added in Phase 4 (`vitest.config.mts` uses existing `vitest`).

## Limitations and considerations
- API/security tests run against a stateful in-memory mock DB/session harness; live PostgreSQL integration tests should still be run against a staging/test database after applying `drizzle/0003_colorful_jigsaw.sql`.
- UI timestamps currently format in the viewer's locale/timezone; the canonical database time remains timezone-aware server/database time.
- PostgreSQL execution, backup/retention policy, privacy impact review, legal review, operational access controls, and deployment migration remain necessary before public release. Kalma is not emergency monitoring.
