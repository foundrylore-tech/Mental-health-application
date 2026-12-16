# KALMA — Community Operations & Moderation Policy (Phase 9)

**Scope:** Public Community (`community_posts`, `community_comments`, `community_reports`, `moderation_actions`, `account_warnings`, `user_blocks`) and Support Circles (`support_circles`, `support_circle_memberships`, `support_circle_reports`, `support_circle_actions`).  
**Operational Honesty Rule:** KALMA does **not** currently staff or promise continuous 24/7 live human moderation. Any moderation response targets depend on actual staffed moderator capacity assigned before opening public registration.

---

## 1. Covered Harm & Policy Categories (`REPORT_REASON_OPTIONS`)

Verified in `src/lib/community/constants.ts` and database `CHECK` constraints (`docs/supabase-phase6-community.sql`, `docs/supabase-phase7-support-circles.sql`):

| Report Reason Slug | Covered Behaviors | Automatic Urgent Safety Notice on Submit? | Escalation Priority |
| --- | --- | --- | --- |
| `self-harm-crisis` (Community) | Self-harm encouragement, suicide glorification, immediate crisis expressions | **Yes** (`urgentNotice: true`) | **P1 — Highest Priority** (surfaces 911 / NCMH 1553 immediately to reporter) |
| `threatening` (Circles) | Direct threats, violence, or urgent danger within a circle | **Yes** (`urgentNotice: true`) | **P1 — Highest Priority** |
| `harassment` | Harassment, targeted abuse, bullying, repeated unwanted contact | No | **P2** |
| `harmful-advice` | Medical misinformation, clinical diagnosis claims, unsafe peer advice | No | **P2** |
| `inappropriate-graphic` | Graphic harmful material or traumatic explicit media/text | No | **P2** |
| `privacy-violation` | Doxxing, exposing personal contact details or private screenshots | No | **P2** |
| `impersonation` | Impersonating Kalma staff, clinicians, licensed therapists, or peers | No | **P2** |
| `spam-scam` | Phishing, financial scams, promotional spam, exploitative solicitation | No | **P3** |
| `other` | Other boundary or community-guideline concerns | No | **P3** |

---

## 2. Moderation Workflow & Permission Boundaries

### A. User-Initiated Safety Tools
- **Blocking (`user_blocks`):** Any active onboarded user can block another member by handle (`block_community_member`) or unblock (`unblock_community_member`). Blocked users' posts and comments are hidden from the viewer via `private.is_blocked_with_viewer(...)`.
- **Content Warnings:** Authors can attach `content_warning` tags; reader UI collapses sensitive text behind an explicit opt-in reveal toggle.
- **Soft Deletion:** Authors can delete their own posts/comments (preserving thread integrity / audit references cleanly).

### B. Support Circle Moderators vs. Global Moderators/Admins
- **Circle Owner / Circle Moderator (`support_circle_memberships.role IN ('owner', 'moderator')`):**
  - Scoped strictly to their single `circle_id` (`is_circle_manager(circle_id)`).
  - Can hide/remove/restore posts and comments inside that circle, dismiss/review circle reports, approve/decline join requests, remove/ban members (`ban_member`), and escalate severe concerns (`escalate_report`) to Global Kalma Moderators.
  - **Cannot** issue global account suspensions, cannot access other circles, and cannot view private `mood_entries`/`journal_entries`.
- **Global Moderator / Admin (`user_access.role IN ('moderator', 'admin')` with `account_status = 'active'`):**
  - Triages community reports (`get_moderation_reports_queue`) and escalated circle reports.
  - Actions allowed via hardened `SECURITY DEFINER` RPCs (`perform_moderation_action`, `perform_global_circle_moderation_action`):
    - `mark_under_review`, `dismiss_report`
    - `hide_post`, `hide_comment`, `remove_content`, `restore_content`
    - `issue_warning` (creates immutable `account_warnings` row surfaced to the user with mandatory policy reason; acknowledged by user via `acknowledge_account_warning`)
    - `suspend_account` (sets `user_access.account_status = 'suspended'`, locking out community/circle/journal/mood writes while keeping audit history)
    - `archive_circle` (locks an entire Support Circle read-only)
  - **Strict Boundary:** Global moderators **never** have read access to `journal_entries`, `mood_entries`, or `auth.users.email`.

---

## 3. Audit Trail & Reconsideration Process

1. **Append-Only Audit Logging:** Every action inserts a signed row in `moderation_actions` (and `support_circle_actions` for circle actions) protected by immutability triggers (`prevent_moderation_action_mutation`, `prevent_circle_action_mutation`). Rows require a 1–300 character reason (`internal_note` optional up to 1,000 characters, visible to moderators only).
2. **Pre-Launch Operational Requirements (Pending Organization Setup):**
   - Designate trained human moderators and publish realistic review-window expectations (do not advertise 24/7 live triage without actual staffing).
   - Establish an off-platform appeal/reconsideration email inbox for suspended accounts or wrongly removed content before enabling `AUTH_SIGNUP_ENABLED`.
