# KALMA — Backup, Recovery & Business Continuity Strategy (Phase 9)

**Status:** **Not Verified / Blocked Pending Supabase Tier Confirmation & Staging Restore Drill**  
**Reason:** This build environment has no Supabase Dashboard/management API access, and live restore drills have not yet been executed against a staging project. Note that the Supabase project observed during SQL verification showed the `FREE` plan badge, which does **not** automatically include automated daily backups or Point-in-Time Recovery (PITR).

---

## 1. Encryption Key Coupling Warning (Critical)

- PostgreSQL backups of `public.journal_entries` store AES-256-GCM **ciphertext**, **IV**, **auth tag**, and **`encryption_key_version`** — never plaintext.
- **If `JOURNAL_ENCRYPTION_KEY` (and any historical keys in `JOURNAL_ENCRYPTION_KEYS_JSON`) is lost, every historical database backup becomes permanently undecryptable.**
- **Rule:** Never delete or overwrite retired decryption keys until all active records have been re-encrypted and retention periods for dependent backups have expired. Store production encryption secrets in a separate access-controlled organization vault (not solely inside one engineer's terminal or Cloudflare UI).

---

## 2. Target Recovery Policy (To Confirm Before Production Launch)

| Control | Recommended Production Minimum | Current Verified State |
| --- | --- | --- |
| Managed Backups | Supabase **Pro** (automated daily backups) + **PITR** (`wal-g`) if budget permits | **Not Verified** (Confirm Supabase project billing plan before launch) |
| Encrypted Journal Keys | 32-byte key + versioned keyring backed up in hardware/org secret manager | Secret-architecture ready (`src/lib/crypto/journal-encryption.ts`); vault custody **Pending Org Setup** |
| Backup Retention Disclosure | Exact day retention (e.g., 7–30 days) disclosed in Privacy Policy; users informed deleted accounts vanish from live DB immediately and from backups upon expiration | Draft disclosure prepared; exact day count **Pending Plan & Counsel Confirmation** |
| Target RPO (Recovery Point Objective) | `<= 24 hours` (daily snapshot) or `<= 5 minutes` (PITR) | **Pending Tier Upgrade** |
| Target RTO (Recovery Time Objective) | `<= 4 hours` (restore DB + rebind Hyperdrive/Cloudflare secrets + verify RLS) | **Not Tested Yet** |

---

## 3. Staging Restore Drill Procedure (Required Before Launch)

1. Trigger or export a logical `pg_dump` / Supabase backup snapshot of a **staging** database containing seeded test users and encrypted `journal_entries`.
2. Restore into a fresh **staging** Postgres/Supabase instance.
3. Verify `JOURNAL_ENCRYPTION_KEY` + `JOURNAL_ENCRYPTION_KEY_VERSION` successfully decrypt restored test journal entries via `/api/journal-entries` and `/api/account/export`.
4. Verify all 22 tables retain `rowsecurity = true` and `docs/supabase-post-phase8-fixes.sql` triggers/helpers remain intact.
5. Document drill date, actual RPO/RTO elapsed, and responsible operator sign-off before opening public signups.
