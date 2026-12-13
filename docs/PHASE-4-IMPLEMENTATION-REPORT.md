# KALMA Phase 4 — Mood check-in & personal history

## Delivered
- Added the `mood_entries` Drizzle table and generated migration `drizzle/0003_colorful_jigsaw.sql`. Mood values are constrained to `really-hard`, `low`, `okay`, `good`, and `great`; timestamps are PostgreSQL `timestamptz` defaults; user deletion cascades; composite `(user_id, created_at)` index supports private history retrieval.
- Replaced the Home preview with a persistent check-in experience, confirmation, retry/error messaging, a “Really hard” optional Support Center link, history entry point, gentle pause suggestion, and existing urgent-help access.
- Added `/mood` with 7/30/90-day filters, limited history results, timestamps, an accessible text/list alternative, empty/loading/error states, and per-entry confirmation/deletion.
- Added authenticated `/api/mood-entries` GET/POST/PATCH/DELETE operations. Reads and mutations are scoped by session user ID; PATCH preserves creation time. POST ignores/forbids extra client fields, and uses server-generated ID and database-generated timestamps. Multiple entries are supported.
- Corrected Phase 3 consent handling: onboarding no longer writes a `disclaimer` acceptance because the flow has no separate explicit disclaimer acceptance control. Existing consent rows and migrations are untouched; no historical consent data is rewritten or deleted. This prevents new unprovided acceptance records.

## Authorization and privacy
Each endpoint validates Better Auth session server-side, verified email, active `user_access` status, and completed profile onboarding. No client user ID is accepted. Every query scopes to the authenticated user; no public/profile/community API is involved. Mood values are not logged or sent to analytics/AI. No RLS was added: current application database access uses privileged server credentials and no verified per-user database role/session propagation exists, so SQL policies would not provide a truthful independent boundary. Protect database credentials and restrict operator access operationally.

## UX and accessibility
Warm Lantern tokens/components retained; five labeled icon choices expose `aria-pressed` selection, keyboard-capable buttons, visible focus, and comfortable mobile tap sizing. History range controls have pressed state, timestamps use `<time>`, and the timeline also has a screen-reader list. The application retains its five-item navigation. Mood is explicitly described as self-recorded information, not clinical assessment. Urgent-help messaging remains accessible.

## Migration and deployment
Migration generated with `npm run db:generate`; SQL reviewed and only adds the new table, constraint, FK, and index. It has **not been executed**: no known development/staging `DATABASE_URL` was available. Do not run against production implicitly. Apply with the project's reviewed Drizzle migration workflow against a dedicated staging/development database (`npm run db:migrate` after setting that environment's `DATABASE_URL`); verify table, FK, constraint, indexes, and app operation before deployment. Deployment requires the migration to be applied before serving the feature.

## Tests actually run
- `npm ci`: passed (npm reported 8 moderate audit vulnerabilities in dependency tree).
- `npm run db:generate`: passed after correcting schema check declaration.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm run test`: passed existing Vitest suite: 1 file, 2 tests. No database/API integration tests were added in this phase; required authorization, cross-user, malformed JSON, failure, rate-limit, pagination, timestamp and duplicate-submission cases remain unverified by automated tests.
- `npm run build`: passed.
- Migration execution/integration tests: not run (no dedicated test database configured).

## Files created/modified
Created: `src/db/modules/mood-entries.ts`, `src/app/api/mood-entries/route.ts`, `src/app/(app)/mood/page.tsx`, `drizzle/0003_colorful_jigsaw.sql`, its Drizzle snapshot/journal updates, this report.
Modified: `src/db/schema.ts`, `src/components/app/mood-checkin.tsx`, `src/app/(app)/home/page.tsx`, `src/app/api/onboarding/route.ts`.

## Dependencies
None added. `npm ci` surfaced 8 moderate npm audit findings; review separately before release.

## Limitations and considerations
- PATCH endpoint is implemented for ownership-scoped correction, but the history UI currently offers deletion, not editing controls; correction through UI is unfinished.
- No cursor pagination; history is capped at 100 entries per request, with bounded offset support. UI requests up to 100.
- No dedicated API/integration/component tests yet; don't treat endpoint behavior as fully security-tested until those tests are added and run against an isolated test database.
- UI timestamps currently format in the viewer's locale/timezone; the canonical database time remains timezone-aware server/database time.
- PostgreSQL execution, backup/retention policy, privacy impact review, legal review, operational access controls, and deployment migration are outside this run and remain necessary. Kalma is not emergency monitoring.
