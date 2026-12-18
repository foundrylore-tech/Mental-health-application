# Phase 11.1 — Make Journal Creation Safe to Retry

**Status:** Code & automated local test suites complete; **database migration pending manual owner apply in Supabase SQL Editor**.  
**Rollout Model:** Migration-first rollout (`docs/supabase-phase11-journal-retry.sql` must be applied before deploying this application build).

---

## 1. Overview

Phase 11.1 eliminates duplicate-entry creation when `POST /api/journal-entries` encounters an ambiguous failure (dropped network connection, lost or malformed HTTP response, or `5xx`/`429` error after persistence) while keeping the Phase 10 safeguard that pauses automatic background retries after an ambiguous create failure.

1. **Client (`src/components/app/journal-autosave.ts`, `src/components/app/journal-workspace.tsx`):**
   - Generates a random in-memory UUID (`clientRequestId`) per new-entry draft via Web Crypto CSPRNG (`crypto.randomUUID()` / `crypto.getRandomValues()`), never derived from title or reflection content and never written to `localStorage`, `sessionStorage`, URLs, or logs.
   - Preserves the first submitted create snapshot (`pendingCreateSnapshot`: normalized `{ title, content, revision, clientRequestId }`) across ambiguous failures and subsequent local typing.
   - Automatic retries remain paused after an ambiguous create failure (`createUnconfirmed = true`). Explicit user retries (`Retry save`, `Save now`, `Save & view`, and `Save & leave`) replay the **original submitted snapshot** with the **same `clientRequestId`**.
   - Once `POST` confirms the original entry (`201` or `200`), if newer edits exist in memory (`currentRevision !== targetRevision`), the status remains `unsaved` (never prematurely marked `saved`) and immediately flushes the latest draft via version-checked `PATCH /api/journal-entries` (`expectedUpdatedAt`). `Saved` appears only when the latest local revision is confirmed persisted.
   - Treats malformed/truncated `2xx` JSON responses on `POST` and `PATCH` as retryable ambiguous failures so in-memory drafts are never dropped or silently considered saved.
   - Rotates `clientRequestId` on new drafts (`loadEntry(null)`) and clears sensitive draft content, snapshots, and request IDs on discard, controller disposal, or unmount/logout.
   - Rejects stale delayed responses via `sessionVersion` checks when switching entries or discarding mid-flight.

2. **Server (`src/app/api/journal-entries/route.ts`):**
   - Accepts optional `clientRequestId` on `POST /api/journal-entries`, strictly validating canonical RFC 4122/9562 UUID strings (`400 Invalid request identifier.` on malformed types/strings) and omitting `client_request_id` when not provided for full backward compatibility.
   - Executes owner-authenticated RLS inserts (`me.supabase`) and encrypts title/content server-side (AES-256-GCM bound to `[userId, entryId, keyVersion]`) without using service role keys or logging sensitive strings/keys.
   - On Postgres unique violation (`23505`) for `(user_id, client_request_id)`, performs an owner-scoped lookup (`eq("user_id", me.id).eq("client_request_id", ...)`), decrypts the stored entry, and:
     - Returns `200 OK` with the canonical decrypted entry (`id`, `title`, `content`, `preview`, `createdAt`, `updatedAt`) when normalized `title` and `content` match exactly.
     - Returns `409 Conflict` (`code: "CREATE_CONFLICT"`) without modifying the stored row or disclosing stored plaintext/keys/`clientRequestId` when the payload differs.
     - Never falls back to a second unkeyed `INSERT` on database errors.

---

## 2. API Contract (`POST /api/journal-entries`)

- **Request Body:** `{ title?: string, content: string, clientRequestId?: string }` (any other property is rejected with `400`).
- **Headers:** `Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache` on all responses.
- **Responses:**
  - `201 Created`: `{ entry: { id, title, content, preview, createdAt, updatedAt } }` — new entry inserted (`client_request_id` omitted from payload).
  - `200 OK`: `{ entry: { id, title, content, preview, createdAt, updatedAt } }` — idempotent replay when `(user_id, client_request_id)` already exists and decrypted normalized `title` & `content` match.
  - `400 Bad Request`: invalid JSON, unknown keys, malformed `clientRequestId`, empty content, or exceeded length caps.
  - `401 / 403`: unauthenticated, cross-origin, unverified email, inactive account, or incomplete onboarding.
  - `409 Conflict`: `{ error, code: "CREATE_CONFLICT" }` when `(user_id, client_request_id)` exists for the same owner with different title/content. Stored row is untouched and never leaked.
  - `429 / 503 / 500`: rate limited, rate limiter/encryption unavailable, or database error (fail closed, no unkeyed fallback).

`GET /api/journal-entries`, `PATCH /api/journal-entries`, `DELETE /api/journal-entries`, and `GET /api/account/export` never select or expose `client_request_id`.

---

## 3. Database Migration & Migration-First Rollout

**Migration file:** `docs/supabase-phase11-journal-retry.sql` (additive, idempotent; historical SQL files untouched).

- Adds nullable column `client_request_id uuid` to `public.journal_entries`.
- Creates partial unique index `journal_entries_user_client_request_idx` on `(user_id, client_request_id) WHERE client_request_id IS NOT NULL`.
- Adds `BEFORE UPDATE` trigger `trg_journal_entries_immutable_client_request` (`preserve_journal_entry_client_request_id()`) so `client_request_id` cannot be modified after insert.
- Leaves `anon` revoked and existing owner-only RLS policies (`auth.uid() = user_id` `TO authenticated`) unchanged.

### Owner Application Order (Migration-First Compatibility)
1. **Preflight check (before apply):** First run the `information_schema.columns` check (also at bottom of `docs/supabase-phase11-journal-retry.sql`) plus preflight queries 1 & 2 (`relrowsecurity` and `pg_policies`). **Skip preflight query #3 (`WHERE client_request_id IS NOT NULL`) on first-time install if `client_request_id` does not exist yet**; run query #3 only when re-applying on an existing `client_request_id` column.
2. **Apply `docs/supabase-phase11-journal-retry.sql` in Supabase SQL Editor first.**
   - Backward compatible with the currently running Phase 10 application: Phase 10 `POST /api/journal-entries` omits `client_request_id` (`NULL`), which is excluded by `WHERE client_request_id IS NOT NULL`, so existing unkeyed inserts continue operating with zero downtime.
3. **Run post-apply read-only verification checks** listed at the bottom of `docs/supabase-phase11-journal-retry.sql` (`client_request_id` nullable `uuid`, partial unique index `journal_entries_user_client_request_idx`, trigger present).
4. **Deploy Phase 11 / 12 application build** (`npm run cf:deploy` / automatic `main` deployment after merge).

### Rollback Guidance
If rolling back application code after deploying Phase 11:
1. Revert Cloudflare Worker deployment to the Phase 10 build first.
2. Optionally run the rollback SQL block commented at the top of `docs/supabase-phase11-journal-retry.sql` (`DROP TRIGGER`, `DROP FUNCTION`, `DROP INDEX`, `DROP COLUMN IF EXISTS client_request_id`).

---

## 4. Operational Notes & Limitations

- **Tab Reloads:** Consistent with Kalma's privacy architecture, unsaved drafts and `clientRequestId` live strictly in React/controller memory (never `localStorage`/`sessionStorage`). Reloading the browser tab discards unsubmitted in-memory draft state.
- **Entry Deletion:** Deleting an entry removes it permanently from `public.journal_entries` (and active UI resets the editor via `loadEntry(null)`). If an external actor deletes an entry row on the server after a client had created it, a subsequent replay with that same `clientRequestId` will see no matching row and treat it as a fresh create.
- **Mocked vs. Live Database Verification:** Automated tests below validate full controller, transport, encryption, and mocked Postgres unique-constraint (`23505` partial index + RLS) behavior locally. Live Supabase staging SQL execution remains pending manual owner application of `docs/supabase-phase11-journal-retry.sql`.

---

## 5. Files Changed

- `docs/supabase-phase11-journal-retry.sql` *(new)*
- `src/app/api/journal-entries/route.ts` *(modified)*
- `src/components/app/journal-autosave.ts` *(modified)*
- `src/components/app/journal-workspace.tsx` *(modified)*
- `src/app/api/journal-entries/route.test.ts` *(modified)*
- `src/components/app/journal-autosave.test.ts` *(modified)*
- `src/app/api/account/account.test.ts` *(modified)*
- `tests/phase11-journal-retry.node.ts` *(new)*
- `docs/PHASE-11-JOURNAL-RETRY.md` *(new)*

---

## 6. Verification Results (Local Automated Suites)

| Check | Command | Outcome | Notes |
| --- | --- | --- | --- |
| TypeScript | `npm run typecheck` | Pass (`0`) | Zero errors |
| ESLint | `npm run lint` | Pass (`0`) | Zero warnings/errors |
| Vitest Unit & API Suite | `npm run test` | Pass (`20` files, `103` tests) | Mocked Supabase store simulates `23505` partial unique index, lost responses, concurrency, cross-user isolation, encryption, and export stripping |
| Pure Node Logic Tests | `npx --yes tsx --test tests/phase9-pure.node.ts tests/phase10-ux-pure.node.ts tests/phase11-journal-retry.node.ts` | Pass (`11/11`) | Covers lost-response replay-then-`PATCH`, delayed responses, rotation, and disposal cleanup |
| Production Next.js Build | `NODE_ENV=production npm run build` | Pass (`0`) | All routes compiled cleanly |
| Cloudflare Worker Build | `NODE_ENV=production npm run cf:build` | Pass (`0`) | `.open-next/worker.js` generated cleanly |
| Live Supabase Staging | Pending owner action | Pending | Requires owner to run `docs/supabase-phase11-journal-retry.sql` in Supabase SQL Editor |
