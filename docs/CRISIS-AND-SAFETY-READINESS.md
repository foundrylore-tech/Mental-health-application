# KALMA — Crisis Resources & Safety Readiness (Phase 9)

**Last Source Verification Date:** `2026-12-15`  
**Verified File:** `src/lib/support-resources.ts`

---

## 1. Published Emergency & Crisis Contact Verification Ledger

Every `status: "verified"` entry in `src/lib/support-resources.ts` was verified against official Philippine government sources on `2026-12-15`:

| Resource ID | Contact Name | Numbers Published | Description | Availability Documented | Official Sources & Verification Date |
| --- | --- | --- | --- | --- | --- |
| `ph-911` | Emergency 911 (Philippines) | `911` | National emergency number for immediate danger | National emergency hotline (`e911.gov.ph`) | `https://e911.gov.ph/emergency-hotline-numbers/` — Checked `2026-12-15` |
| `ncmh-crisis-hotline` | NCMH Crisis Hotline | Nationwide `1553`; Toll-free alternate `1800-1888-1553`; Smart/TNT `0919-057-1553`; Globe/TM `0917-899-8727`, `0966-351-4518` | Crisis hotline of the National Center for Mental Health (Department of Health) | Described by DOH/PIA as open 24/7 (`PIA`, 28 October 2025) | `https://ncmh.gov.ph/contact-us/`, `https://pia.gov.ph/news/luzon/doh-mental-health-programs-crisis-hotlines-available-this-undas/` — Checked `2026-12-15` |
| `other-hotlines` | Other national and local hotlines | *None (`status: "pending"`)* | Placeholder notice stating additional nonprofit/LGU hotlines will only appear after official source verification | Not applicable | Policy guard in `src/lib/support-resources.ts` |
| `professionalDirectory` | Professional directory | *None (`status: "pending"`)* | Placeholder notice stating licensed providers will only appear after credential verification | Not applicable | Policy guard in `src/lib/support-resources.ts` |

---

## 2. Persistent Urgent-Help Controls & Safety Boundaries Audit

Verified across marketing (`src/components/marketing/navbar.tsx`, `footer.tsx`), app shell (`src/components/app/app-shell.tsx`), `/support`, `/support/urgent`, `/community`, and `/support-circles`:

1. **Always-Reachable Urgent Help:** `"Need help now?"` header control (`/` public shell + authenticated app shell) navigates/opens urgent resources and `/support/urgent` without requiring login or JS database calls (`src/lib/support-resources.ts` is plain bundled data so it renders even if Supabase is offline).
2. **Explicit Platform Limitations:**
   - `/support/urgent` and global footers explicitly state: KALMA is a wellness and peer-support app, **not** a medical/clinical/diagnostic service, does **not** operate 24/7 monitoring, and cannot dispatch emergency responders.
   - Community report submission (`POST /api/community/reports`) and Support Circle report submission (`POST /api/support-circles/[circleId]/reports`) explicitly return a compassionate `supportGuidance` banner (`emergencyNumber: "911"`, `crisisHotline: "1553"`, `urgentPath: "/support/urgent"`) clarifying that submitting a report alerts moderators (when available), **not** emergency services.
   - Support Circle write trigger (`validate_support_circle_write()`) and moderation name checks actively reject circle names impersonating Kalma staff, doctors, therapists, psychiatrists, counselors, or emergency/crisis hotlines.
3. **Copy & Tone Review:** Verified in headless Chromium (`2026-12-15`) that urgent support copy is calm, non-judgmental, compassionate, and avoids clinical/diagnostic claims.

---

## 3. Ongoing Verification Cadence

- **Pre-Launch:** Re-verify `911` and NCMH (`1553`, mobile lines) within 7 days prior to public registration launch.
- **Post-Launch:** Quarterly calendar check against `e911.gov.ph` and `ncmh.gov.ph`, updating `lastVerified` only after live confirmation.
