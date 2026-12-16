# KALMA — Private Journal Encryption Security Report (Phase 9)

**Module Audited:** `src/lib/crypto/journal-encryption.ts`, `src/app/api/journal-entries/route.ts`, `src/app/api/account/export/route.ts`, `docs/supabase-rls-schema.sql`

---

## 1. Security Model Classification

KALMA implements **server-side application-layer encryption** (not client-side zero-knowledge end-to-end encryption). Private journal titles and contents are encrypted in the Next.js/Cloudflare Worker runtime **before** persistence to PostgreSQL `public.journal_entries` and decrypted only in authorized server routes (`/api/journal-entries` and `/api/account/export`) for the authenticated, email-verified, active account owner.

---

## 2. Cryptographic Implementation Verification

| Control | Implementation (`src/lib/crypto/journal-encryption.ts`) | Verification Status |
| --- | --- | --- |
| Cipher & Key Length | `aes-256-gcm` with strictly validated 32-byte keys (`64` hex chars or canonical `44`-char base64 / `43`-char base64url via `parseEncryptionKey`) | **Verified** (`journal-encryption.test.ts`, `phase9-pure.node.ts`) |
| Weak / Missing Key Handling | Rejects short passphrases/empty strings with `JournalEncryptionConfigError`; never hardcodes fallback keys and never writes plaintext on failure | **Verified** |
| Initialization Vector (IV) | Fresh `randomBytes(12)` generated per encryption call | **Verified** |
| Authentication Tag | 16-byte GCM auth tag validated on decryption (`AUTH_TAG_BYTES = 16`, canonical base64 check) | **Verified** |
| Additional Authenticated Data (AAD) | `["kalma-journal-entry", 1, userId, entryId, keyVersion]` bound to every cipher block — prevents cross-user or cross-entry ciphertext swapping even by a DBA | **Verified** |
| Key Versioning & Rotation | Supports active `JOURNAL_ENCRYPTION_KEY_VERSION` + historical keyring `JOURNAL_ENCRYPTION_KEYS_JSON` behind `JournalKeyProvider` interface | **Verified** |
| Database Storage | `journal_entries` stores only `ciphertext`, `iv`, `auth_tag`, `encryption_key_version`, timestamps, and `user_id` | **Verified** (`supabase-rls-schema.sql`) |
| Export Isolation | `/api/account/export` decrypts server-side only for authenticated owner; omits `ciphertext`, `iv`, `auth_tag`, `encryption_key_version`; marks undecryptable/corrupted entries gracefully without failing the entire export | **Verified** (`account.test.ts`, `phase9-pure.node.ts`) |

---

## 3. Data Leakage & Logging Audit

- Inspected `src/app/api/journal-entries/route.ts`, `src/app/api/account/export/route.ts`, `src/lib/crypto/journal-encryption.ts`, and `src/components/app/journal*`:
  - Zero `console.log`/`console.error` calls print plaintext titles, contents, IVs, or keys.
  - All API responses return `Cache-Control: private, no-store, max-age=0` + `Pragma: no-cache` + `X-Content-Type-Options: nosniff`.
  - No third-party analytics SDK or client-side telemetry captures journal titles, bodies, or mood states.
  - `JOURNAL_ENCRYPTION_KEY` has no `NEXT_PUBLIC_*` prefix and is stored exclusively as a server environment secret.

---

## 4. Key Management, Rotation, Backup & KMS Path

1. **Production Key Provisioning:** Generate a separate 32-byte secret (`openssl rand -hex 32` or `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`) stored in Cloudflare Worker Secrets (`wrangler secret put JOURNAL_ENCRYPTION_KEY`) and mirrored into an offline/approved organization password/secret vault (never in Git or `.env*` commits).
2. **Safe Key Rotation Procedure:**
   1. Move current `JOURNAL_ENCRYPTION_KEY` under its existing version tag (e.g., `"v1"`) into `JOURNAL_ENCRYPTION_KEYS_JSON='{"v1":"<old-key>"}'`.
   2. Set new `JOURNAL_ENCRYPTION_KEY="<new-32-byte-key>"` and `JOURNAL_ENCRYPTION_KEY_VERSION="v2"`.
   3. Deploy: existing `v1` rows continue decrypting via `getKeyByVersion("v1")`, while new writes and updates encrypt under `v2`.
3. **Backup & Account Deletion Coupling:** Because Supabase database backups retain encrypted rows for the backup retention window, **never** destroy active encryption keys needed for legitimate disaster recovery, and disclose backup retention windows honestly (do not claim instantaneous purge from immutable backups).
4. **Future KMS / Envelope Encryption Path:** `JournalKeyProvider` (`getActiveKey()`, `getKeyByVersion()`) is already abstracted so a future KMS-wrapped data-encryption-key (DEK) provider can replace `envJournalKeyProvider` without modifying journal routes or database schemas. No external KMS is configured today.
