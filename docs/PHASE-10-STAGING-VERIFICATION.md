# KALMA — Phase 10 Staging Verification Pack & Test Matrix

**Target Repository:** `foundrylore-tech/Mental-health-application`  
**Date:** `2026-12-17`  
**Scope:** Staging verification harness instructions, execution matrix, and expected security behavior for pre-production evaluation.

---

## 1. Overview & Safety Rules

This document outlines the operational security verification matrix and expected behaviors for staging environments prior to any production release or public registration opening (`AUTH_SIGNUP_ENABLED="false"`).

### Mandatory Staging Safety Rules
1. **Never use real user credentials, PII, actual journal contents, or production database instances** for testing.
2. **Always use isolated staging Supabase projects and disposable synthetic accounts (Account A & Account B)**.
3. **Never expose secrets (`SUPABASE_SERVICE_ROLE_KEY`, `JOURNAL_ENCRYPTION_KEY`, `RATE_LIMIT_SECRET`, database connection strings) in test output, logs, or reports**.
4. **All destructive tests (e.g., account deletion)** must be executed on disposable test accounts only.

---

## 2. Staging Verification Matrix

> **Reconciliation Note (`2026-12-17`, Phase 10 Prompt 3):** Rows below originally labeled `"Staging Verified / ..."` in Prompt 1 reflect **automated Vitest/pure unit checks or static SQL review (`Local or CI Verified`)**, **not** live execution against a deployed staging Supabase/Cloudflare Worker environment. Live staging status remains **`Not Run — Owner or External Pending`** until executed against an isolated staging environment (`docs/PHASE-10-OWNER-RELEASE-CHECKLIST.md`).

| Area / Scenario | Test Steps | Expected Staging Result | Local / CI Coverage | Live Staging Status |
| --- | --- | --- | --- | --- |
| **1. Unauthenticated & Guarded Access** | 1. Access protected API routes (`/api/account/export`, `/api/account/delete`, `/api/mood-entries`) without session.<br>2. Access with invalid auth token / expired session. | HTTP `401 Unauthorized` or redirect to `/sign-in`. Cache-Control: `private, no-store, max-age=0`. | **Local or CI Verified** (Vitest + local HTTP smoke check) | **Not Run — Owner or External Pending** |
| **2. Two-Account Data Isolation (A vs B)** | 1. Log in as Account A, create mood, encrypted journal entry, and community post.<br>2. Log in as Account B, attempt to read, update, or delete Account A's records directly via PostgREST or API. | HTTP `403 Forbidden` or empty result sets (`[]`/`null`). Account B cannot read, decrypt, or mutate Account A's private data. | **Local or CI Verified** (mocked Vitest + `node:test` AES-GCM AAD isolation) | **Not Run — Owner or External Pending** |
| **3. Community Report Handle Masking & Omission** | 1. Account A submits a community report (`target_type: "user"`) targeting Account B.<br>2. Account A requests `GET /api/account/export`. | Exported JSON includes `targetHandle: "account_b_handle"` but **no `targetId` property** and no internal account UUIDs for other members. | **Local or CI Verified** (`account.test.ts`) | **Not Run — Owner or External Pending** |
| **4. Complete-or-Fail Personal Export** | 1. Seed export data across multiple collections.<br>2. Inject a corrupted journal entry or simulate database query failure.<br>3. Request `GET /api/account/export`. | HTTP `500 Internal Server Error` (Complete-or-Fail). Zero partial payloads emitted, zero ciphertexts/keys leaked. | **Local or CI Verified** (`account.test.ts`) | **Not Run — Owner or External Pending** |
| **5. Fail-Closed Durable Rate Limiting** | 1. In staging production mode (`NODE_ENV=production`), intentionally misconfigure Hyperdrive/Database config or HMAC secret.<br>2. Send sign-in or export requests. | HTTP `503 Service Unavailable` with `RATE_LIMIT_UNAVAILABLE_MESSAGE`. Zero in-memory fallback permitted in production. | **Local or CI Verified** (`rate-limit.test.ts`) | **Not Run — Owner or External Pending** |
| **6. Account Deletion Safety** | 1. Send `POST /api/account/delete` without CSRF origin, without correct password, or without confirmation phrase.<br>2. Send valid request with correct password and `"DELETE MY ACCOUNT"` phrase. | - Rejects invalid requests with `403`, `401`, or `400`.<br>- Successfully deletes user via Supabase Admin SDK, clears session, and redirects to `/sign-in?deleted=1`. | **Local or CI Verified** (`account.test.ts` + `phase9-pure.node.ts`) | **Not Run — Owner or External Pending** |
| **7. SQL Transactional RLS Integrity** | 1. Run transactional SQL tests (`TEST 1` through `TEST 8`) inside an isolated staging Postgres session wrapped in `BEGIN; ... ROLLBACK;`. | All tests pass, verifying policy restrictions on blocked users, immutable audit trails, and RLS bypass protections. | **Implemented (SQL)** (static SQL audit + structural checks 1–6 reported in prior user screenshot) | **Not Run — Owner or External Pending** |

---

## 3. Execution Instructions for Staging Administrators

1. **Provision Staging Environment:** Connect your staging OpenNext deployment to an isolated Supabase project with all migrations (`docs/supabase-*.sql`) and RLS policies applied.
2. **Configure Environment Secrets:** Ensure Cloudflare Worker staging secrets (`SUPABASE_SERVICE_ROLE_KEY`, `JOURNAL_ENCRYPTION_KEY`, `RATE_LIMIT_SECRET`) are correctly populated.
3. **Run Test Harness:** Execute unit and integration tests against staging API routes using test runner suites (`npm run test`).
4. **Sign-Off:** Review error logs to ensure all rate-limiter and database exceptions remain fully sanitized without infrastructure metadata or canaries.
