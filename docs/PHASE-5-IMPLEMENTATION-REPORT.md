# KALMA — Phase 5 Implementation Report: Private Journal & Encrypted Personal Reflections

## 1. Completed Features
- Built a complete, owner-only **Private Journal** at `/journal` replacing the Phase 2 placeholder screen.
- Authenticated, email-verified, active, onboarded users can create, read, edit, autosave, manually save, browse paginated history, and permanently delete personal reflections.
- Application-layer **AES-256-GCM** encryption protects both entry titles and reflection content before PostgreSQL persistence.
- Optional, non-pressuring writing prompts help users get started without forcing or auto-submitting content.

## 2. Journal User Experience
- **Journal Home (`/journal`)**: Displays `"Your thoughts deserve a place to rest."`, a clear privacy & non-emergency disclosure, an expandable `"Privacy & safety details"` explanation, a `"New entry"` button, an inviting empty state for first-time users, and a paginated chronological history (`15` entries per page, newest first, with `"Show older entries"`).
- **Entry Reader**: Comfortable reading width (`max-w-[65ch]`), clean typographic hierarchy, creation and last-edited timestamps, `"Edit"`, and `"Delete"` actions.
- **Distraction-Free Editor**: Clean title (`optional`, up to `160` chars) and auto-expanding plain-text writing surface (`1..50,000` chars), live accessible status messages (`"Saving…"`, `"All changes saved."`, `"You have unsaved changes."`, `"Unable to save. Please try again."`), explicit `"Save now"` and `"Save & view"` actions, optional prompts, unsaved-changes leave confirmation + `beforeunload` warning, and Warm Lantern Light/Dark theme support.

## 3. Database Schema
- Added modular Drizzle schema `src/db/modules/journal-entries.ts` exported via `src/db/schema.ts`.
- Table `journal_entries` stores:
  - `id` (primary key)
  - `user_id` (foreign key with `ON DELETE CASCADE`)
  - `ciphertext` (non-null base64 AES-256-GCM ciphertext)
  - `iv` (non-null base64 12-byte initialization vector)
  - `auth_tag` (non-null base64 16-byte GCM authentication tag)
  - `encryption_key_version` (non-null key version identifier, e.g. `"v1"`)
  - `created_at` (timezone-aware timestamp, preserved on edits)
  - `updated_at` (timezone-aware timestamp, updated on edits)
- Composite index `journal_entries_user_created_idx (user_id, created_at)` supports paginated newest-first owner queries.
- No plaintext title, plaintext content, or clinical metadata columns exist in PostgreSQL.

## 4. SQL Migration Details
- Generated Drizzle migration `drizzle/0004_flowery_weapon_omega.sql` via `npm run db:generate` (along with snapshot/journal updates in `drizzle/meta/`).
- Updated `docs/supabase-rls-schema.sql` Section 5 with `public.journal_entries` (`uuid` `id`/`user_id` referencing `auth.users(id) ON DELETE CASCADE`, idempotent legacy `text`-to-`uuid` guard, `preserve_journal_entry_timestamps()` trigger, strict `auth.uid() = user_id` RLS policies for `authenticated`, and `REVOKE ALL ... FROM anon`).
- **Pending Execution**: Neither `drizzle/0004_flowery_weapon_omega.sql` nor the Section 5 addition in `docs/supabase-rls-schema.sql` was executed against a live database from this workspace because no staging/dev `DATABASE_URL` or Supabase SQL credential is configured here.

## 5. Encryption Architecture
- Implemented `src/lib/crypto/journal-encryption.ts` using Node.js `node:crypto` (compatible with both Node.js and Cloudflare Workers `nodejs_compat`).
- Algorithm: **AES-256-GCM** authenticated encryption with a fresh cryptographically random 12-byte IV (`randomBytes(12)`) per write and 16-byte authentication tag verification.
- **Additional Authenticated Data (AAD)**: Every ciphertext binds `["kalma-journal-entry", 1, userId, entryId, encryptionKeyVersion]`, preventing cross-user, cross-entry, or key-version tampering.
- Payload: Canonical JSON `{ title, content }` encrypted before DB `INSERT` or `UPDATE`.
- **Honest Encryption Scope**: This is **server-side application-layer encryption**, not end-to-end client-only encryption. It protects stored database contents from ordinary plaintext inspection or leaked SQL backups lacking `JOURNAL_ENCRYPTION_KEY`, while the application server decrypts entries for the authenticated owner.

## 6. Encryption Key Management
- Server-only environment variable: `JOURNAL_ENCRYPTION_KEY` (32 bytes encoded as 64 hex chars or canonical 44-char base64 / 43-char base64url).
- Optional version/rotation variables: `JOURNAL_ENCRYPTION_KEY_VERSION` (defaults to `"v1"`) and `JOURNAL_ENCRYPTION_KEYS_JSON` (JSON map of historical `{ version: encodedKey }`).
- Keys are read exclusively on the server via `getRuntimeEnv()` (supporting Node env and Cloudflare Workers secrets), never prefixed with `NEXT_PUBLIC_`, never logged, and never defaulted to insecure values. Missing or invalid keys fail closed with HTTP `503`.
- **Rotation Strategy**: Add previous key versions to `JOURNAL_ENCRYPTION_KEYS_JSON`, set `JOURNAL_ENCRYPTION_KEY` + `JOURNAL_ENCRYPTION_KEY_VERSION` to the new active version, then optionally re-encrypt older rows in a controlled batch job before retiring old keys.
- Provider abstraction (`JournalKeyProvider`) allows swapping in a managed KMS or envelope encryption without rewriting `/api/journal-entries` or UI flows.

## 7. API Operations (`/api/journal-entries`)
- **`GET`**: Supports paginated summaries (`?limit=15&offset=0`, returning `title`, `preview`, `createdAt`, `updatedAt`, `hasMore`) and single-entry detail (`?id=<id>`, returning full decrypted `title`, `content`, `createdAt`, `updatedAt`). Never returns raw ciphertext or cryptographic metadata.
- **`POST`**: Validates title (`0..160` chars) and non-empty content (`1..50,000` chars), generates `entryId` server-side via `randomUUID()`, derives `userId` strictly from the authenticated session, encrypts before storage, and returns `201`.
- **`PATCH`**: Verifies ownership, decrypts existing record to verify integrity, enforces optimistic concurrency via `expectedUpdatedAt` + conditional `updated_at` predicate, preserves `created_at`, advances `updated_at`, and returns `409 Conflict` with `latestEntry` on concurrent modification.
- **`DELETE`**: Verifies ownership, deletes the single matching row scoped to `user_id`, and returns `200` or `404` for already-deleted entries.

## 8. Authentication and Access Controls
- `(app)/layout.tsx` and `(app)/journal/page.tsx` both enforce `requireUser()` server-side.
- Every `/api/journal-entries` handler verifies: valid Supabase session, confirmed email (`email_confirmed_at`), active `user_access.account_status`, completed `profiles.onboarding_completed`, and same-origin verification on `POST`/`PATCH`/`DELETE`.
- Per-user rate limiting protects read (`120/hr`), create (`30/hr`), update (`180/hr`), and delete (`30/hr`) routes.
- No moderator/admin journal viewer, community integration, profile exposure, or mood-history mixing exists.

## 9. Privacy Protections
- Plaintext journal content is never stored in `localStorage`, `sessionStorage`, `IndexedDB`, URL query parameters, analytics, or logs.
- Both `(app)/journal/page.tsx` (`force-dynamic`, `robots: { index: false, follow: false }`) and `/api/journal-entries` (`Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache`) prevent shared caching.
- No external AI, sentiment-detection, or automated moderation services receive journal text.
- Urgent-help access remains persistently reachable via the existing `AppShell` and inside the journal privacy/safety copy.

## 10. Autosave Implementation
- Implemented in `src/components/app/journal-autosave.ts` and wired into `src/components/app/journal-workspace.tsx`.
- Debounces edits (`1200ms`), skips empty/whitespace-only drafts so blank entries are never created, tracks monotonic local revisions to prevent outdated responses from clearing dirty state or falsely showing `"All changes saved."`, serializes in-flight saves so rapid typing during an initial `POST` upgrades cleanly to a `PATCH`, preserves drafts in memory across temporary network errors with safe retry, and keeps manual `"Save now"` available.

## 11. Concurrency Handling
- Each `PATCH` sends `expectedUpdatedAt` and executes an atomic conditional update matching `(id, user_id, updated_at)`.
- Simultaneous edits in another tab/session receive HTTP `409 Conflict` with the latest decrypted entry, letting the user explicitly choose **"Load newer saved version"** or **"Overwrite with my changes"**.

## 12. Data Deletion Behavior
- Deleting an entry removes its row immediately from the active `journal_entries` table for that account.
- Individual entry deletions do **not** destroy shared encryption keys; therefore existing encrypted PostgreSQL backups retain encrypted rows until those backups expire under the hosting provider's backup retention schedule.
- If `JOURNAL_ENCRYPTION_KEY` (or a historical version in `JOURNAL_ENCRYPTION_KEYS_JSON`) is permanently lost, affected ciphertext records cannot be decrypted.

## 13. Automated Testing Results
- Added `src/lib/crypto/journal-encryption.test.ts` (encryption, AAD cross-user/entry binding, ciphertext/tag/IV tampering detection, missing/invalid key failure, key rotation, preview formatting).
- Added `src/app/api/journal-entries/route.test.ts` (auth/verified/suspended/onboarding/CSRF gates, empty/extra-field validation, missing/invalid key `503` fail-closed behavior, ciphertext DB inspection, private cache headers, cross-user isolation, pagination, `409` concurrency conflict + `createdAt` preservation, permanent deletion, rate limits, DB errors, and log-leak assertions using a stateful in-memory mock Supabase/RLS harness).
- Added `src/components/app/journal-autosave.test.ts` (empty entry prevention, debounced autosave, in-flight revision serialization, network retry recovery, `409` conflict recovery).
- Ran `npm run test` (Vitest): **6 test files, 29 tests passed**.
- **Unexecuted against live DB**: Live PostgreSQL/Supabase migration and real-network E2E persistence remain pending until `docs/supabase-rls-schema.sql` (Section 5) and `JOURNAL_ENCRYPTION_KEY` are applied to the target environment.

## 14. Regression Testing Results
- Existing Phase 3 (`src/lib/auth/phase3.test.ts`), Phase 4 (`src/app/api/mood-entries/route.test.ts`), and handle tests (`src/lib/handles.test.ts`) all continued passing inside `npm run test`.
- Existing routes (`/home`, `/mood`, `/community`, `/relax`, `/more`, `/support`, `/support/urgent`) and `AppShell` navigation/themes were preserved without regression.

## 15. Dependencies Added
- None. Built using existing Node.js `node:crypto`, Drizzle ORM, Supabase SSR/JS, Lucide icons, and Radix Dialog primitives.

## 16. Files Created and Modified
- **Created**:
  - `src/db/modules/journal-entries.ts`
  - `drizzle/0004_flowery_weapon_omega.sql` (plus Drizzle snapshot/journal metadata in `drizzle/meta/`)
  - `src/lib/crypto/journal-encryption.ts`
  - `src/lib/crypto/journal-encryption.test.ts`
  - `src/app/api/journal-entries/route.ts`
  - `src/app/api/journal-entries/route.test.ts`
  - `src/components/app/journal-autosave.ts`
  - `src/components/app/journal-autosave.test.ts`
  - `src/components/app/journal-workspace.tsx`
  - `docs/PHASE-5-IMPLEMENTATION-REPORT.md`
- **Modified**:
  - `src/db/schema.ts`
  - `src/app/(app)/journal/page.tsx`
  - `.env.example`
  - `src/types/cloudflare.d.ts`
  - `docs/supabase-rls-schema.sql`

## 17. Deployment Environment Requirements
1. Set `JOURNAL_ENCRYPTION_KEY` (32-byte key via `openssl rand -hex 32` or `openssl rand -base64 32`) as a **runtime secret** in Cloudflare Workers / deployment environment (and `.env.local` for local dev). Never prefix with `NEXT_PUBLIC_`.
2. Optionally set `JOURNAL_ENCRYPTION_KEY_VERSION` (defaults to `"v1"`) and `JOURNAL_ENCRYPTION_KEYS_JSON` when rotating keys.
3. Apply Section 5 of `docs/supabase-rls-schema.sql` in Supabase SQL Editor (or apply `drizzle/0004_flowery_weapon_omega.sql` in a Drizzle-managed staging DB).
4. Ensure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `AUTH_SIGNUP_ENABLED` are properly configured in runtime variables/secrets.

## 18. Known Limitations
- Live PostgreSQL/Supabase end-to-end execution could not run from this sandbox because database/Supabase secrets are not attached here.
- Journal uses server-side application-layer encryption (not zero-knowledge client-side E2EE).
- Browser tests for mobile viewports (`360px`, `390px`, `430px`) were verified structurally against Warm Lantern responsive layout rules; manual device smoke testing should follow deployment.

## 19. Security Considerations
- Protect `JOURNAL_ENCRYPTION_KEY` using production secret management and restrict operator access.
- Backups remain encrypted with the active/historical key version; do not delete historical key versions from `JOURNAL_ENCRYPTION_KEYS_JSON` until all entries encrypted under those versions are re-encrypted or retired.
- Periodic security review should verify Supabase RLS policies on `public.journal_entries` remain enabled and `anon` grants remain revoked.

## 20. Recommended Next Development Phase
- **Phase 6**: Community & Moderation Foundations (or Account Privacy Controls, Data Export & Account Erasure, depending on product roadmap priority) — ensuring journal entries remain strictly excluded from all community/moderation surfaces.
