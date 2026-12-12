# Kalma — Phase 1: Product Foundation & UI/UX Architecture

> **Provenance note.** When Phase 2 began, this repository contained only the untouched Next.js + Drizzle starter: no `docs/` folder, no Phase 1 document, no design tokens, no design-system page. This file was therefore **written during Phase 2** from the Phase 1 brief so the project has a durable foundation document. It is a faithful condensation of the brief's requirements and the decisions Phase 2 implemented — not a recovered original. Review and amend it.

## Discovery (state of the project at the start of Phase 2)

| Area | Finding |
| --- | --- |
| Stack | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS 4, Drizzle ORM 0.45, `pg`, PostgreSQL |
| Structure | `src/app` (starter homepage + `/api/health`), `src/db/{index,schema}.ts` |
| Auth | None |
| Components / design | None. Starter page used ad-hoc slate colors |
| Concerns | Homepage queried Postgres (static pages would fail without DB); `db/index.ts` threw at import without `DATABASE_URL`; Drizzle config had hardcoded credentials and was JSON (cannot read env); no migration workflow; `push` was the only schema path |

Decision: **keep the stack.** It suits a mobile-first, content + community product and needs no replacement.

## A. Product overview & positioning

Kalma is a mental **wellness, self-care and peer-support** platform. *"A place where you don't have to pretend that everything is okay."*
It is **not** a medical product: no diagnosis, no treatment or cure claims, no replacement for professional care, and **not an emergency monitoring service**.

## B. Audience & needs

People experiencing anxiety, low mood, stress, burnout, loneliness or difficult life situations (initial focus: Philippines; mobile-first, mid-range Android, mobile data).
Needs: feel safe and unjudged · low-effort ways to express themselves · people with similar experiences · calming activities · private reflection · clear routes to professional/urgent help.

## C. MVP vs. future

- **MVP:** accounts with pseudonymous identity; mood check-in; private journal; community feed with topics, reporting, blocking and content warnings; Support Center with *verified* resources; Relax (breathing, grounding); moderation tooling; privacy settings, data export/deletion.
- **Later:** Support Circles (moderated groups), Play (puzzles, coloring, daily challenge), peer-support requests, notifications, professional directory, mood insights.
- **Deliberately excluded:** direct messaging (harassment/grooming risk), AI "therapist", public follower counts/likes-as-status, gamified streaks that could shame missed days.

## D. Sitemap & navigation

Public: `/` · `/about` · `/support` · `/support/urgent` · `/legal/{terms,privacy,community-guidelines,disclaimer}` · `/sign-in` · `/get-started`
App: Home · Community · (Support Circles) · Relax · (Play) · Journal · Support Center · Profile & Settings (More)
Mobile bottom bar (5): Home, Community, Relax, Journal, More. Desktop: left sidebar. "Need help now?" is persistent on every screen.

## E. Roles & permissions

| Role | Capabilities |
| --- | --- |
| Visitor | Public pages, Support Center, urgent help |
| Member | Own profile, journal (private), mood, post/reply, report, block, join circles |
| Circle host (peer volunteer) | Welcome/guide a circle; **no clinical role**, no access to private data |
| Moderator | Review reports/queue, remove content, warn/limit users; no access to journals |
| Admin | Role management, resource directory, audit log; access to personal data is minimal, logged and justified |
Principle: least privilege, enforced server-side; roles stored in the database, never trusted from the client.

## F. Key journeys (summary)

1. **Register/onboard:** landing → choose pseudonym → short consent (privacy, guidelines, "not a medical service") → optional interests → land on Home. No real name, no photo required.
2. **First check-in:** five labelled choices → warm response → if "really hard", gentle link to support options (never alarmist).
3. **Join a circle:** browse → read circle rules and "peers, not professionals" notice → join → host welcome.
4. **Create a post:** topic → text → optional content warning → guideline reminder → submit → pre-/post-moderation per risk.
5. **Request peer support:** pick what kind of support (listening, company, tips) → explicit notice that this isn't emergency help → posted to chosen space.
6. **Urgent resources:** always one tap away from any page, works without account or database.

## G. Visual identity — "Warm Lantern"

A softly lit room at dusk: warm paper surfaces, sage-teal as the calm primary, apricot as the lantern glow, lavender/sky/moss as quiet module accents. Fraunces for selected emotional headings, Inter for UI. Calm without boredom: restrained motion, generous whitespace, one idea per card. **Urgent Clay Red is reserved for urgent-help surfaces.**

## H. Design system (initial specification)

Implemented in Phase 2 — see `PHASE-2-IMPLEMENTATION-REPORT.md` for tokens, components and rules.
Palette: Canvas `#FAF7F2` · Surface `#FFFFFF` · Sunken `#F3EEE6` · Primary `#2F6F68` · Primary Soft `#DCEBE8` · Lavender `#6D62A8` · Apricot `#B5622E` · Sky `#3E7494` · Moss `#5D7A3A` · Urgent `#B0392F`. Dark ("Evening"): Canvas `#17161C` · Surface `#201F27` · Text `#EDEAF2`.
4px spacing scale · 12–24px radii · warm subtle shadows · WCAG 2.2 AA.

## I. Technology architecture

Keep Next.js App Router with server components by default; client components only for interaction. PostgreSQL + Drizzle with **versioned SQL migrations** (not `push`) in production. Radix primitives for accessible overlays; Tailwind 4 tokens via `@theme`. Authentication (Phase 3): server-side sessions with secure, HTTP-only cookies; hashed passwords (Argon2id/bcrypt) or a vetted provider; rate limiting; CSRF protection.

## J. Database entities (high level; introduced phase by phase)

`users` (pseudonym, role, status) · `sessions` · `profiles/settings` · `mood_entries` (user) · `journal_entries` (user, private) · `topics` · `posts` (author, topic, content-warning) · `comments` · `reactions` · `circles` · `circle_memberships` · `support_requests` · `reports` (reporter, target) · `blocks` (blocker, blocked) · `moderation_actions` (moderator, target, reason) · `audit_log` · `resources` (name, contact, source, last_verified, status).
Relationships: a user has many mood/journal entries, posts, comments, memberships, blocks and reports; posts belong to topics or circles; reports target posts/comments/users and produce moderation actions.

## K. Security, privacy, moderation, safety

- Pseudonymous identities; no real-name or location requirement.
- Journals and mood data private by default; encrypted at rest at the infrastructure level; **data minimisation** — collect only what a feature needs.
- Philippine **Data Privacy Act of 2012 (RA 10173)** considered from the start: consent for sensitive personal information, data-subject rights (access, correction, erasure/blocking, portability), DPO designation, privacy impact assessment, breach procedure. *These are to be confirmed with qualified counsel; nothing here asserts compliance.*
- Reporting, blocking, content warnings, rate limits, link/PII filtering, moderator queue with audit trail.
- Role-based access enforced server-side.
- Crisis: always-visible urgent help; **only verified contacts** (source + date); explicit statement that Kalma does not monitor for emergencies. No 24/7 human support promised unless staffed and operational.
- Members are never positioned as professionals; no diagnosing, no medication advice, no discouraging professional care.

## L. Roadmap

1. **Phase 1** — Foundation (this document)
2. **Phase 2** — Design system, app shell, public pages, support pages, migration groundwork
3. **Phase 3** — Authentication, pseudonymous profiles, roles, first schema + migrations
4. **Phase 4** — Mood check-in & private journal persistence
5. **Phase 5** — Community: topics, posts, comments, reporting, blocking, content warnings
6. **Phase 6** — Moderation tooling and audit log
7. **Phase 7** — Support Circles and peer-support requests
8. **Phase 8** — Relax and Play modules
9. **Phase 9** — Privacy/data tools, notifications, professional directory (verified), hardening, legal review, launch readiness

## M. Risks & practical mitigations

| Risk | Mitigation |
| --- | --- |
| A user in acute crisis uses the app instead of emergency help | Persistent urgent help; honest "not monitored" messaging; verified contacts only; crisis-language detection to *surface resources* (not to diagnose) in a later phase |
| Harmful content / harassment | Reports, blocking, moderation SLAs we can actually meet, rate limits, content warnings, staged rollout |
| Peers giving medical advice | Guidelines, UI reminders, moderator removal, no professional titles for members |
| Sensitive-data breach | Data minimisation, encryption, least privilege, audit log, incident plan, DPO |
| Misleading/outdated hotline data | Source + last-verified date on every contact; scheduled re-verification; pending status otherwise |
| Moderator burnout | Rotations, tooling, clear escalation paths, support for moderators |
| Feature sprawl | Strict phase gates; MVP excludes DMs and AI therapy |
| Legal exposure | Draft documents clearly labelled; professional legal review before launch |
