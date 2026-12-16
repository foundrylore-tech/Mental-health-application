# KALMA — Backup, Recovery & Business Continuity Strategy (Phase 9.1)

**Plan Context:** Supabase **Free** plan (confirmed by project owner; accepted plan constraint)  
**Overall Control Posture:** **Manual Compensating Control Documented — Off-Site Copy & Staging Restore Rehearsal Not Yet Verified**

| Backup / Recovery Component | Current Honest Status |
| --- | --- |
| Supabase-managed daily backups / PITR | **Not available on current Free plan — accepted plan limitation** |
| Manual CLI logical backup procedure | **Documented** (verified against current official Supabase CLI & backup docs) |
| Actual encrypted off-site backup copy | **Not verified** (owner has not yet executed & confirmed an off-site copy outside Supabase & GitHub) |
| Staging restore & journal decryption rehearsal | **Not verified** (must be completed cleanly in an isolated staging project before live launch) |
| Auth / Storage / external settings & app secrets | **Not covered by SQL dump** — tracked in Section 3 & Section 4 separately |

> **Important Framing:** The absence of automatic daily backups and PITR on the Supabase Free plan is an expected platform tier constraint, **not** an application code defect and **not** a blocker to continuing local/staging development. However, a manual logical dump is a **compensating control** (higher RPO than daily snapshots or PITR) and cannot be treated as full recoverability until an encrypted off-site backup and staging restore rehearsal have been verified.

---

## 1. Current Supabase Plan Capabilities

Per Supabase's current official backup documentation and pricing:

- **Supabase Free Plan:** Does **not** include automatic daily database backups and does **not** include Point-in-Time Recovery (PITR). Supabase officially recommends that Free-plan projects regularly export logical database backups using the Supabase CLI (`supabase db dump`) and maintain off-site copies. Upgrading to a paid tier is **not** required to create manual logical backups.
- **Supabase Paid Plans (Reference Only):**
  - **Pro:** Automatic daily database backups retained for **7 days**.
  - **Team:** Automatic daily database backups retained for **14 days**.
  - **Enterprise:** Automatic daily database backups retained for **up to 30 days**.
  - **PITR:** Available only as a paid add-on on eligible paid plans for second-level recovery (`wal-g`).
- **Residual Risk on Free Plan:** Between manual CLI dumps, newly written user records (`mood_entries`, `journal_entries`, community/circle posts, `user_consents`) cannot be rolled back or recovered via Supabase snapshots. Keep `AUTH_SIGNUP_ENABLED="false"` in `wrangler.jsonc` until a verified off-site backup + staging restore rehearsal and launch sign-offs are complete.

---

## 2. Owner-Run Manual Off-Site Logical Backup Procedure

The current official Supabase CLI backup/restore procedure separates the PostgreSQL logical export into three files (`roles.sql`, `schema.sql`, `data.sql`) for cleaner dependency ordering and version compatibility.

### 2.1 Prerequisites & Tooling Check

`supabase db dump` invokes `pg_dump` inside a **Docker container** matching Supabase's Postgres toolchain. Do **not** assume Docker is available in every GitHub Codespaces or remote dev container—check before running:

```bash
supabase --version
docker info >/dev/null && echo "Docker daemon is reachable"
```

Verify both commands succeed on the trusted operator workstation before taking a backup. Also inspect `/.gitignore` to ensure `/backups/`, `roles.sql`, `schema.sql`, `data.sql`, `*.dump`, `*.sql.gz`, `*.sql.age`, `*.sql.gpg`, and `*.tar.gz.{age,gpg}` are ignored (while leaving `docs/*.sql` and `drizzle/*.sql` tracked).

### 2.2 Provide the Database Connection String Safely

Obtain the direct Postgres or session pooler connection string from the Supabase Dashboard (**Connect** -> Session pooler / Direct connection) only at execution time:

- **Never** echo, commit, paste into issues/chats, or save the URI/password in shell scripts, `.env` files committed to Git, or CI logs.
- Read the value interactively into an unprinted shell variable and create a permission-restricted gitignored folder:

```bash
umask 077
BACKUP_DATE="$(date -u +%Y-%m-%d)"
BACKUP_DIR="backups/${BACKUP_DATE}"
mkdir -p "${BACKUP_DIR}" && chmod 700 "${BACKUP_DIR}"

read -rsp "Enter Supabase DB connection URI (input hidden): " SUPABASE_DB_URL
echo
export SUPABASE_DB_URL
```

### 2.3 Run the 3-Step Official `supabase db dump` Export

Using current Supabase CLI v3/v4 syntax (`--remote=<database-url>` / `--remote="$SUPABASE_DB_URL"` per `supabase-db-remote`; older CLI v1/v2 releases used the deprecated `--db-url "$SUPABASE_DB_URL"` flag):

```bash
# 1. Roles & grants
supabase db dump --remote="$SUPABASE_DB_URL" -f "${BACKUP_DIR}/roles.sql" --role-only

# 2. Application schemas (tables, views, functions, triggers, RLS policies)
supabase db dump --remote="$SUPABASE_DB_URL" -f "${BACKUP_DIR}/schema.sql"

# 3. Table row data (bulk COPY format; excludes Storage vector system tables if present)
supabase db dump --remote="$SUPABASE_DB_URL" -f "${BACKUP_DIR}/data.sql" \
  --use-copy --data-only \
  -x "storage.buckets_vectors" \
  -x "storage.vector_indexes"

# Immediately clear secret URI from shell memory after dump finishes
unset SUPABASE_DB_URL
```

### 2.4 Encrypt Locally and Move Off-Site

Never upload unencrypted `data.sql` plaintext/ciphertext dumps or store backups inside GitHub or the same Supabase project:

```bash
# Archive and encrypt locally before leaving the workstation (age example, or use gpg --symmetric --cipher-algo AES256)
tar -czf - -C backups "${BACKUP_DATE}" | age -p -o "backups/kalma-backup-${BACKUP_DATE}.tar.gz.age"
# Or with GPG:
# tar -czf - -C backups "${BACKUP_DATE}" | gpg --symmetric --cipher-algo AES256 --output "backups/kalma-backup-${BACKUP_DATE}.tar.gz.gpg"

sha256sum "backups/kalma-backup-${BACKUP_DATE}.tar.gz.age"
```

1. Copy the encrypted archive (`kalma-backup-YYYY-MM-DD.tar.gz.age` or `.gpg`) to an **owner-controlled off-site destination** separate from both Supabase and the GitHub repository (e.g., encrypted private cloud vault, hardware-encrypted drive, or restricted private object storage).
2. Store the decryption passphrase for the archive in your organization password manager (**separate** from the off-site storage location and **separate** from `JOURNAL_ENCRYPTION_KEY`).
3. Verify the uploaded artifact's SHA-256 checksum matches and shred/remove unencrypted local `.sql` files inside `backups/${BACKUP_DATE}/` once verified.

### 2.5 Suggested Manual Cadence & Operational Ownership

Because **no automated schedule exists** on the Free plan, the owner must manually execute and verify each run:
- **Pre-launch / active development:** At least **weekly** plus **mandatory immediately before and after every schema migration or structural SQL edit**.
- **If controlled pilot/beta users are enabled later on Free plan:** **Daily** manual dump + off-site sync before any maintenance window (or upgrade to Supabase Pro before opening wider user signups).

### 2.6 Manual Backup Verification Ledger (Zero Secrets or User Data)

| Date/Time (UTC) | Project Ref | CLI Version | Generated Files | Encrypted Artifact SHA-256 & Off-Site Location | Completion Status | Verification Status |
| --- | --- | --- | --- | --- | --- | --- |
| `_YYYY-MM-DD HH:MM_` | `_<project-ref>_` | `_supabase x.y.z_` | `roles.sql`, `schema.sql`, `data.sql` | `_sha256 (encrypted archive)_` | Pending first owner run | **Not verified** |

---

## 3. Exact Scope & Exclusions of `supabase db dump`

The three generated SQL files (`roles.sql`, `schema.sql`, `data.sql`) are **not** a full Supabase project backup. Per current official Supabase CLI documentation:

1. **Excluded Internal Schemas:** `supabase db dump` excludes Supabase-managed schemas (`auth`, `storage`, `realtime`, `supabase_functions`, etc.) and extension-managed schemas by default.
2. **Default Command Is Schema-Only:** Running `supabase db dump` without `--role-only` / `--data-only` produces only schema DDL (excluding managed schemas), **not** roles or table row data.
3. **Auth Settings & Identity Recovery:** Project-level Auth configuration (Redirect URL allowlist, Site URL, SMTP/email templates, password policy, OAuth/SSO providers) is **not** captured by SQL dumps and must be exported/documented separately in Supabase Dashboard configuration notes. User identity rows inside `auth.users` live inside the `auth` schema—confirm any account-migration/recovery path separately during staging drills.
4. **Storage Bytes & Bucket Metadata:** SQL dumps do **not** contain file bytes stored in Supabase Storage buckets.
   - **Codebase Inventory Check (`2026-12-15`):** Inspection of `src/` shows **0** calls to `supabase.storage`, `.storage.from`, or `createBucket`. KALMA does not currently store user files in Supabase Storage. If file uploads or avatar buckets are added in a future phase, a separate Storage object sync/backup procedure becomes mandatory.
5. **Edge Functions, Realtime, Vault & External Services (Verified Code Inventory):**
   - **Supabase Edge Functions / Realtime / Vault (`pgsodium`):** `0` usages found in `src/` (`not used`).
   - **Cloudflare Workers Secrets (`wrangler secret put`):** Runtime secrets (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `JOURNAL_ENCRYPTION_KEY`, `JOURNAL_ENCRYPTION_KEY_VERSION`, `JOURNAL_ENCRYPTION_KEYS_JSON`, `RESEND_API_KEY`) live in Cloudflare Worker secrets, outside SQL dumps.
   - **Cloudflare Hyperdrive (`HYPERDRIVE` binding):** Reaches Supabase Postgres for `public.api_rate_limits` (`src/lib/rate-limit.ts`). Rate-limit buckets are ephemeral sliding windows (`> 24h` purged) and `public.api_rate_limits` schema lives in `schema.sql`.
   - **Cloudflare R2 (`NEXT_INC_CACHE_R2_BUCKET`):** Used strictly by OpenNext for Next.js incremental cache (`wrangler.jsonc`); holds no authoritative user database records.
   - **Resend (`EMAIL_FROM` / `RESEND_API_KEY`):** Outbound transactional email delivery (`src/lib/email.ts`) only; sender/DNS configuration and API key require separate Cloudflare/Resend credential backup.

---

## 4. Protecting KALMA's Private Journal Encryption Key Separately

`public.journal_entries` stores AES-256-GCM **ciphertext**, **12-byte IV**, **16-byte auth tag**, and **`encryption_key_version`** (`src/lib/crypto/journal-encryption.ts`). Each entry's AAD binds `[userId, entryId, keyVersion]`.

- **SQL Dumps Contain Zero Decryption Keys:** Without the matching 32-byte key(s), restored `journal_entries` rows remain permanently undecryptable.
- **App-Layer Key vs. Supabase Vault:** KALMA uses **application-layer** AES-256-GCM encryption executed inside Next.js / Cloudflare Workers (`JOURNAL_ENCRYPTION_KEY`, `JOURNAL_ENCRYPTION_KEY_VERSION`, `JOURNAL_ENCRYPTION_KEYS_JSON`). **Do not conflate this with Supabase Vault (`vault.decrypted_secrets`) or Postgres `pgsodium` Transparent Column Encryption**, neither of which KALMA uses.
- **Strict Custody Rules:**
  1. Never place `JOURNAL_ENCRYPTION_KEY` or `JOURNAL_ENCRYPTION_KEYS_JSON` inside the backup `.tar.gz.*` archive, the Git repository, `.env.example`, or CI/GitHub Actions logs.
  2. Never store the key solely in Cloudflare Worker settings (Cloudflare Worker secrets are write-only in the UI and cannot be read back after entry).
  3. Store the current key (`v1` or active version) and all retired historical keys (`JOURNAL_ENCRYPTION_KEYS_JSON`) in a dedicated, access-controlled password manager / hardware-backed organization secret vault separate from off-site database dumps.
  4. Never delete, rotate, or overwrite the production key during documentation updates or staging drills.
- **Current Blocker Note:** Because production vault custody and key recovery have not yet been independently verified by the operator in this workspace, **journal key recoverability remains an open prerequisite (`Not verified`)** prior to live user launch.

---

## 5. Safe Staging Restore & Decryption Rehearsal Plan

Execute this rehearsal strictly against a **separate staging Supabase project and staging Worker environment** — **never** against production, **never** running `drizzle` migrations on production, and **never** weakening RLS, `REVOKE` grants, or privacy boundaries to force tests to pass.

1. **Provision / Select Isolated Staging Project:** Create or select a dedicated staging Supabase project (and paired staging Worker/secret environment). Never point `STAGING_DB_URL` at production.
2. **Pre-Restore Privilege Review (Required Before Running SQL Files):**
   - Per official Supabase backup/restore documentation, a fresh target Supabase project configures default role privileges (`ALTER DEFAULT PRIVILEGES`) that can inadvertently grant broader permissions (e.g., to `anon`, `authenticated`, or `service_role`) than intended on restored objects, and `roles.sql` may reference `supabase_admin` or `cli_login_postgres` statements that require careful inspection.
   - Before executing `schema.sql` / `data.sql` in staging, **inspect `roles.sql` and the target project's current `\ddp` default privileges** in `psql` and apply only pre-reviewed `ALTER DEFAULT PRIVILEGES ... REVOKE ...` statements needed so `anon` and `authenticated` receive **only** the grants intended by KALMA's migrations (do **not** blindly execute unreviewed privilege resets).
3. **Restore Roles, Schema & Data in Official Order:**
   ```bash
   read -rsp "Enter STAGING Supabase DB connection URI (input hidden): " STAGING_DB_URL
   echo
   psql \
     --single-transaction \
     --variable ON_ERROR_STOP=1 \
     --file roles.sql \
     --file schema.sql \
     --file data.sql \
     --dbname "$STAGING_DB_URL"
   unset STAGING_DB_URL
   ```
   Confirm `pg_tables.rowsecurity = true` across all 22+ public tables (`+` legacy locked-down tables), verify `public.is_blocked_between` remains revoked from `PUBLIC`/`anon`/`authenticated`, verify column-level `SELECT`/`INSERT`/`UPDATE` grants match `docs/FINAL-RLS-SECURITY-MATRIX.md` & `docs/supabase-post-phase8-fixes.sql`, and confirm `private.*` helpers and `SECURITY DEFINER` `SET search_path` functions remain intact.
4. **Reconfigure Project-Level Items Omitted by SQL Dump:** Verify staging Supabase Auth settings (Site URL, Redirect URLs, email confirmation templates, custom SMTP/Resend if configured) and custom role passwords if any were created outside Supabase defaults.
5. **Restore Storage Objects (If Applicable in Future):** Confirmed **N/A today** (`0` Storage bucket usages in `src/`); if Storage is introduced later, restore buckets, policies, and objects prior to app verification.
6. **Provision Staging Secrets Safely:** Configure staging `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RATE_LIMIT_SECRET`, `HYPERDRIVE`, and the matching synthetic/test `JOURNAL_ENCRYPTION_KEY` (and `JOURNAL_ENCRYPTION_KEYS_JSON` if verifying rotated records) via `wrangler secret put` — never print or commit secret values.
7. **Verify Encrypted Journal Decryption (Without Exposing Plaintext):** Using synthetic/test accounts in staging, load `/journal` or invoke `GET /api/journal-entries` and `GET /api/account/export`, verifying HTTP `200`, `manifest.complete === true`, and coherent title/body rendering in UI assertions **without** logging decrypted journal bodies, IVs, tags, or keys to terminal logs.
8. **Verify Core App Journeys with Synthetic Test Users:** Confirm sign-in, onboarding status, mood logs (`mood_entries`), community posts/comments/reactions, support circles/invitations, daily challenges/favorites, and `POST /api/account/delete` cascade behavior work cleanly under intact RLS.
9. **Record Rehearsal Evidence:** Log the staging restore date, CLI/`psql` versions, success/failure outcomes, omissions discovered, and operator sign-off below. **Do not mark this control verified until completed end-to-end.**

| Rehearsal Date (UTC) | Staging Project Ref | Dump Artifact Tested | RLS / Grant Check | Journal Decryption Check | Outcome & Omissions |
| --- | --- | --- | --- | --- | --- |
| `_Pending owner execution_` | `_<staging-ref>_` | `_Pending_` | **Not verified** | **Not verified** | **Not verified** — awaiting owner staging rehearsal |

---

## 6. Official Supabase References Verified

- Supabase CLI `supabase db dump` reference: https://supabase.com/docs/reference/cli/supabase-db-remote
- Supabase Free-plan backup FAQ: https://supabase.com/kb/faqs/platform/free-plan-backups
- Supabase database backups guide: https://supabase.com/docs/guides/platform/backups
- Supabase CLI backup and restore guide: https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- Supabase CLI global flags reference: https://supabase.com/docs/reference/cli/global-flags
- Supabase pricing & plan retention comparison: https://supabase.com/pricing
