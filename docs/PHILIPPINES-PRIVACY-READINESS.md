# KALMA — Philippine Personal Data Protection Readiness (Phase 9)

**Jurisdiction Focus:** Republic of the Philippines — Data Privacy Act of 2012 (Republic Act No. 10173)  
**Disclaimer:** This engineering readiness assessment prepares KALMA for **qualified Philippine legal and Data Protection Officer (DPO) review**. It is **not legal advice** and does **not** constitute certification of statutory compliance.

---

## 1. Applicable Legal & Regulatory Reference Sources

All statutory and regulatory requirements below were checked against official sources (accessed `2026-12-15`):

| Reference | Official Source | Relevant Scope for KALMA | Engineering Requirement Mapped |
| --- | --- | --- | --- |
| Republic Act No. 10173 (Data Privacy Act of 2012), Section 3(l) & Section 13 | Official Gazette / NPC (`privacy.gov.ph`) | Information about an individual's **health** / mental wellbeing constitutes **Sensitive Personal Information**; processing is generally prohibited absent explicit consent or statutory exception | Separate private health/emotional entries (`mood_entries`, `journal_entries`), encrypt journal payloads at rest, block ad-tech/analytics tracking, record explicit `user_consents` |
| RA 10173 Chapter IV (Sections 16–18) — Rights of the Data Subject | Official Gazette / NPC (`privacy.gov.ph`) | Rights to be informed, object, access, rectification, **erasure or blocking**, and **data portability** | Self-service RA 10173 JSON export (`GET /api/account/export`), self-service account deletion (`POST /api/account/delete`), `/more` Privacy & Account Controls, draft Privacy Notice |
| NPC Circular No. 2023-04 (Guidelines on Consent) | National Privacy Commission (`privacy.gov.ph`, issued 2023) | Consent must be freely given, specific, informed, evidenced by written/electronic/recorded means, granular, and revocable | Explicit consent recording in `public.user_consents` (`terms`, `privacy`, `community_guidelines`, `age_18_plus`) with `policy_version` and `accepted_at` |
| NPC Circular No. 2023-06 (Security of Personal Data, superseding 16-01) | National Privacy Commission (`privacy.gov.ph`, issued 2023) | Organizational, physical, and technical security controls (encryption, access control, least privilege, logging hygiene) | RLS across 22 tables, column-level UUID revocations, AES-256-GCM journal encryption, HttpOnly cookies, no-store cache headers, sanitized logging |
| NPC Circular No. 16-03 (Personal Data Breach Management) | National Privacy Commission (`privacy.gov.ph`) | 72-hour mandatory breach notification to NPC (`breach@privacy.gov.ph`) and affected data subjects when sensitive data threshold triggers | Incident-response escalation procedure documented in `docs/PRODUCTION-MONITORING-AND-INCIDENT-RESPONSE.md` |

---

## 2. Draft Legal & Governance Documents Status

All user-facing legal and safety policy pages explicitly render a prominent **"Draft — awaiting professional legal review"** notice banner in the UI (`/legal/privacy`, `/legal/terms`, `/legal/community-guidelines`, `/legal/disclaimer`). The following remain **Drafts Pending Qualified Legal/DPO Approval**:

1. **Terms of Service** (`/legal/terms`) — Draft
2. **Privacy Policy / Privacy Notice** (`/legal/privacy`) — Draft
3. **Community Guidelines** (`/legal/community-guidelines`) — Draft
4. **Mental Wellness Disclaimer** (`/legal/disclaimer`) — Draft
5. **Data Retention Policy** — Draft (documented engineering targets below; retention schedule & backup purge wording require counsel confirmation)
6. **User Rights and Data Request Policy** — Draft (in-app export/deletion built; DPO/manual escalation contact details pending appointment)

---

## 3. Data Minimization & Isolation Controls Implemented

- **Private Mood & Journal Isolation:** `mood_entries` and `journal_entries` have zero foreign keys or views touching Community, Support Circles, or Moderation. Journal payloads store only AES-256-GCM ciphertexts in Postgres.
- **Pseudonymous Community Presence:** Public posts, comments, and circle discussions show member handles (`profiles.handle`), never `auth.users.email` or raw internal UUIDs.
- **Zero Ad-Tech / Behavioral Analytics:** Zero third-party ad networks, tracking pixels, or session-replay tools exist in the codebase.
- **Abuse Rate-Limiter IP Minimization:** `src/lib/rate-limit.ts` hashes client IP/user rate-limit keys with SHA-256 + server salt before storing windows in `api_rate_limits`, and samples deletion of windows older than 24 hours.

---

## 4. Provisional 18+ Age Restriction Disclosure

Registration and onboarding include an adult self-attestation (`age_18_plus` recorded in `user_consents`, prominently shown on `/get-started`). **This simple checkbox is a provisional product gate and has NOT been legally validated as sufficient age assurance under Philippine law or minor-protection regulations.** Counsel must confirm whether additional age-assurance or guardian-consent exclusions are needed prior to public launch.

---

## 5. Self-Service Data Export & Account Deletion Lifecycle

1. **Data Export (`GET /api/account/export`, `/more`):**
   - Requires authenticated session, verified email, active account status, completed onboarding; rate-limited `5 / 3600s`.
   - Decrypts `journal_entries` strictly server-side using `decryptJournalEntryPayload` (omitting `ciphertext`, `iv`, `auth_tag`, `encryption_key_version`).
   - Returns ephemeral `kalma-personal-data-YYYY-MM-DD.json` download with `Cache-Control: private, no-store, max-age=0` & `X-Content-Type-Options: nosniff`; zero export archives are persisted on server/R2 storage.
2. **Account Deletion (`POST /api/account/delete`, `/more` -> `/sign-in?deleted=1`):**
   - Requires same-origin verification, current password reauthentication (via stateless anon client), exact phrase `"DELETE MY ACCOUNT"`, and checkbox acknowledgement; rate-limited `3 / 3600s`.
   - Deletes `auth.users(id)` via server-only `SUPABASE_SERVICE_ROLE_KEY`.
   - PostgreSQL cascade & `docs/supabase-post-phase8-fixes.sql` triggers execute:
     - **Deleted immediately:** `profiles`, `user_access`, `user_consents`, `mood_entries`, `journal_entries`, `community_posts`, `community_comments`, `community_reactions`, `user_blocks`, `community_reports`, `account_warnings` (recipient), `support_circle_memberships`, `support_circle_invitations`, `support_circle_posts`, `support_circle_comments`, `support_circle_reports`, `support_circle_notifications`, `user_activity_favorites`, `daily_challenge_completions`.
     - **Owned Support Circles (`support_circles`):** Automatically transferred via `validate_support_circle_write()` to the longest-standing active non-suspended moderator, or else oldest active non-suspended member, or archived (`owner_id = NULL`, `archived_at = now()`) if empty.
     - **Audit Records (`moderation_actions`, `support_circle_actions`, `account_warnings.issued_by`):** Preserved for platform integrity with actor UUIDs set to `NULL` (`ON DELETE SET NULL`).
   - **Honest Backup Disclosure:** Active records delete immediately from the primary database; any previously created encrypted off-site manual `supabase db dump` archives (or managed daily/PITR snapshots if later upgraded to a paid plan) retain historical records until purged/expired under the documented retention schedule (see `docs/BACKUP-AND-DISASTER-RECOVERY.md`).

---

## 6. Philippine Legal Readiness Checklist (Pending External Sign-Off)

- [ ] **Pending External Approval:** Appoint formal Data Protection Officer (DPO) and publish DPO contact address in `/legal/privacy`.
- [ ] **Pending External Approval:** Privacy counsel review & finalization of `/legal/{terms,privacy,community-guidelines,disclaimer}`, Data Retention Policy, and User Rights Request SOP.
- [ ] **Pending External Approval:** Complete formal Privacy Impact Assessment (PIA) and National Privacy Commission (NPC) registration assessment (per RA 10173 threshold rules).
- [ ] **Pending External Approval:** Confirm legal sufficiency of provisional `18+` checkbox gate.
- [ ] **Pending Staging Execution:** Execute live staging test of `/api/account/export` and `/api/account/delete` end-to-end with `SUPABASE_SERVICE_ROLE_KEY` provisioned.
