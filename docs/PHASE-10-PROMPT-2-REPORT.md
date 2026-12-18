# KALMA — Phase 10 Prompt 2: Mobile UX, Calm Interaction States & Usability Report

**Date:** `2026-12-17`  
**Assignment:** Phase 10 / Prompt 2 of 3 — Mobile-first user experience, calm interaction states, accessibility, and usability regression fixes without creating new product modules or loosening privacy/safety controls.

---

## 1. Real UX & Resilience Defects Found and Fixed

### A. Journal Autosave Race Condition, Discarded Drafts & Keyboard Focus (`HIGH`)
- **Routes / Files:** `/journal` (`src/components/app/journal-autosave.ts`, `src/components/app/journal-workspace.tsx`, `src/components/app/journal-autosave.test.ts`)
- **Bugs Found:**
  1. **Stale in-flight save race:** When a create or update request was in flight and the member switched entries (`loadEntry()`) or accepted a conflict version (`acceptConflictLatest()`), the resolving HTTP response mutated the *newly active* entry's `entryId`, `updatedAt`, `status`, or `errorMessage` and triggered `onPersisted`.
  2. **Missing keyboard focus outline:** `#journal-entry-title` and `#journal-entry-content` suppressed focus rings (`focus:outline-none focus-visible:outline-none`) with no replacement indicator (WCAG 2.4.7 failure).
  3. **Dirty state after Discard:** Clicking "Discard changes" switched views without resetting pending autosave controller state.
- **Fixes Applied:**
  - Added a `sessionVersion` counter in `createJournalAutosaveController` (incremented on `loadEntry` and `acceptConflictLatest`) so stale in-flight `ok`, `conflict`, or `error` responses return early before modifying `inFlight`, `state`, or firing `onPersisted`.
  - Restored calm accessible focus rings (`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60`) on journal title and reflection inputs while keeping the borderless writing surface.
  - Reset the autosave controller cleanly via `controller.loadEntry(...)` when leaving via "Discard changes".
  - Mapped API failures through shared `getResponseErrorMessage`.

### B. Silent Error Swallowing & Feed-Wiping Pagination Failures in Community & Support Circles (`HIGH`)
- **Routes / Files:** `/community`, `/support-circles`, `/support-circles/[circleId]` (`src/components/app/community-workspace.tsx`, `src/components/app/support-circles-directory.tsx`, `src/components/app/support-circle-workspace.tsx`)
- **Bugs Found:**
  1. In `SupportCircleWorkspace`, non-OK responses on circle posts (`postsRes`) or members (`membersRes`) silently fell back to `[]`, showing misleading empty states (e.g., `"No reflections shared here yet"`) on server/rate-limit errors (`429`/`500`/`503`). Furthermore, `handleLoadMorePosts` had no error handling for `!res.ok` or thrown network errors.
  2. In `SupportCirclesDirectory`, a failed invitations fetch silently substituted `[]` (`"No Support Circle invitations"`), and a failed `"Load more circles"` pagination request called `setError(...)`, wiping already-loaded circles off the screen.
  3. In `CommunityWorkspace`, a failed `"Show older posts"` pagination fetch called `setError(...)`, hiding already-loaded community posts.
- **Fixes Applied:**
  - Added explicit `postsError`, `membersError`, and `invitationsError` states rendered with calm retryable `Alert tone="error"` banners instead of misleading empty states.
  - Added explicit error handling and toast feedback in `handleLoadMorePosts`.
  - Changed `append === true` error handling in both `CommunityWorkspace` and `SupportCirclesDirectory` to surface a non-destructive error toast while preserving loaded items in view.

### C. React Strict-Mode Side Effects Inside Timer State Updaters (`HIGH`)
- **Routes / Files:** `/relax/mindfulness`, `/relax/sounds` (`src/components/app/mindfulness-session.tsx`, `src/components/app/soundscape-player.tsx`)
- **Bugs Found:**
  1. `MindfulnessSessionView` called `setStatus("completed")` inside `setRemainingSeconds(prev => ...)` state updater.
  2. `SoundscapePlayer` called `void handleStop()` (mutating multiple React states and stopping Web Audio nodes) inside `setRemainingSeconds(prev => ...)` state updater, and ended without visible confirmation when the timer auto-stopped.
- **Fixes Applied:**
  - Consolidated mindfulness session `status` + `remainingSeconds` into one atomic state transition in the interval callback.
  - Switched soundscape timer countdown to compute remaining time from a deadline timestamp inside the `setInterval` callback and show a calm `"Soft timer finished and faded out gently."` notice on auto-fade completion.

### D. Accessibility Landmarks, Narrow `360px` Visual Polish & Auth State Separation (`HIGH` / `MEDIUM`)
- **Routes / Files:** `/onboarding`, `/verify-email`, `/support/urgent`, `/sign-in`, `/get-started`, `/forgot-password`, `/reset-password` (`src/app/(public)/onboarding/page.tsx`, `src/app/(public)/verify-email/page.tsx`, `src/app/(public)/support/urgent/page.tsx`, `src/components/marketing/auth-form.tsx`)
- **Bugs Found (Confirmed in Live Headless Chromium):**
  1. **Nested `<main>` landmarks:** Both `/onboarding` and `/verify-email` rendered an inner `<main>` inside `(public)/layout.tsx`'s `<main id="main-content">` (`2` `<main>` landmarks reported in browser DOM check).
  2. **`360px` layout friction:** On `/onboarding`, placing `border-t` directly on `<fieldset>` caused the HTML divider line to bisect the right edge of the `"Important information (working drafts)"` `<legend>` at `360px` width; checkbox `<label>` tap rows were also shorter than `44px`. On `/support/urgent`, `<ShieldAlert>` compressed horizontally when the heading wrapped on `360px`.
  3. **AuthForm error vs. success semantics:** Success notices in forgot/reset password modes were stored in `error` state and all form errors were rendered inside `bg-primary-soft` with `role="status"` instead of `bg-error-soft text-error-ink` (`role="alert"`). Auth navigation links also fell below `44px` tap height.
- **Fixes Applied:**
  - Converted inner `<main>` tags on `/onboarding` and `/verify-email` to `<div>`, restoring a single `<main>` landmark across all routes.
  - Moved `border-t` to a wrapper `<div>` above `<fieldset>` on `/onboarding` and raised checkbox `<label>` rows to `min-h-11` (`44px+`).
  - Added `shrink-0 items-start` alignment to `<ShieldAlert>` on `/support/urgent`.
  - Separated `successMessage` (`bg-success-soft`, `role="status"`) from `error` (`bg-error-soft`, `role="alert"`) in `AuthForm`, raised `"Sign in"` / `"Forgot password?"` / `"Create account"` links to `min-h-11`, and wired calm HTTP status mapping.

### E. Mobile `BottomNav` Active State, Worker UTC Clock Leak, Error Boundary Logging & Touch Targets (`MEDIUM`)
- **Files:** `src/lib/navigation.ts`, `src/components/layout/app-nav.tsx`, `src/components/ui/local-timestamp.tsx`, `src/app/(app)/home/page.tsx`, `src/app/error.tsx`, `src/components/layout/urgent-help.tsx`, `src/components/ui/tabs.tsx`, `src/components/app/favorite-toggle-button.tsx`, `src/components/app/community-post-card.tsx`, `src/app/(app)/mood/page.tsx`, `src/components/app/mood-checkin.tsx`, `src/lib/http-error.ts`
- **Fixes Applied:**
  - Added `isBottomNavItemActive()` so mobile `BottomNav` keeps `More` highlighted (`aria-current="page"`) on secondary mobile routes (`/mood`, `/support-circles`, `/play`, `/challenges`, `/support`, `/moderation`) without causing desktop `SidebarNav` double-highlighting.
  - Added `<LocalTimestamp>` (`useSyncExternalStore`) on `/home` so the latest mood check-in renders in the viewer's local timezone after hydration rather than Cloudflare Worker UTC.
  - Updated `src/app/error.tsx` to log only `error.digest` when present rather than raw `Error` objects.
  - Standardized shared `mapHttpErrorMessage` / `getResponseErrorMessage` (`401`, `429`, `503`, `5xx`) in `src/lib/http-error.ts`.
  - Raised mobile touch targets to `>= 44px` (`min-h-11` / `size-11`) across `UrgentHelp` mobile pill (`min-h-11 lg:min-h-10 lg:h-10`), `TabsTrigger`, `FavoriteToggleButton`, `CommunityWorkspace` filter chips & header link, `CommunityPostCard` menu/reaction/reply controls, `SupportCirclesDirectory` filter chips & notification links, and `MoodPage` edit chips.

---

## 2. Changed Files Inventory

- **Created:**
  - `src/lib/http-error.ts`
  - `src/components/ui/local-timestamp.tsx`
  - `src/lib/ux-helpers.test.ts`
  - `tests/phase10-ux-pure.node.ts`
  - `docs/PHASE-10-PROMPT-2-REPORT.md`
- **Modified:**
  - `src/lib/navigation.ts`
  - `src/components/layout/app-nav.tsx`
  - `src/components/layout/urgent-help.tsx`
  - `src/components/ui/tabs.tsx`
  - `src/components/app/journal-autosave.ts`
  - `src/components/app/journal-autosave.test.ts`
  - `src/components/app/journal-workspace.tsx`
  - `src/components/app/community-workspace.tsx`
  - `src/components/app/community-post-card.tsx`
  - `src/components/app/support-circle-workspace.tsx`
  - `src/components/app/support-circles-directory.tsx`
  - `src/components/app/mindfulness-session.tsx`
  - `src/components/app/soundscape-player.tsx`
  - `src/components/app/favorite-toggle-button.tsx`
  - `src/components/app/mood-checkin.tsx`
  - `src/components/marketing/auth-form.tsx`
  - `src/app/(app)/home/page.tsx`
  - `src/app/(app)/mood/page.tsx`
  - `src/app/(public)/onboarding/page.tsx`
  - `src/app/(public)/verify-email/page.tsx`
  - `src/app/(public)/support/urgent/page.tsx`
  - `src/app/error.tsx`
  - `src/app/api/account/account.test.ts` *(corrected string-quote boundary on raw member UUID negative assertion `expect(text).not.toContain('"u99"')` so it does not falsely match rep-post `targetId: "cp-u99-target"`)*
- **Protected & Unmodified:** `wrangler.jsonc`, `open-next.config.ts`, `src/db/index.ts`, `src/lib/runtime-env.ts`, `src/lib/auth/server.ts`, `.github/workflows/ci.yml`, `docs/supabase-*.sql`, `drizzle/*`. `public/assets/aistudio/` remains empty.

---

## 3. Verification Summary (Explicit Status Separation)

### Verified Locally
- **`npm run typecheck` (`tsc --noEmit`):** Passed (`0` errors).
- **`npm run lint` (`eslint .`):** Passed (`0` errors, `0` warnings).
- **`npm run test` (`vitest run`):** Passed (**20/20 test files passed, 94/94 tests passed**), including new `src/lib/ux-helpers.test.ts` (3 tests), expanded `src/components/app/journal-autosave.test.ts` (5 tests), and `src/lib/security/static-asset-guard.test.ts`.
- **`npx --yes tsx --test tests/phase9-pure.node.ts tests/phase10-ux-pure.node.ts`:** Passed (**9/9 tests passed**).
- **`NODE_ENV=production npm run build`:** Passed cleanly across all static, SSG, and dynamic routes.
- **`NODE_ENV=production npm run cf:build` (`opennextjs-cloudflare build`):** Passed cleanly (`.open-next/worker.js` generated).
- **`bun audit --audit-level=high`:** Passed (`0` high/critical vulnerabilities across `825` packages).

### Browser-Tested (Headless Chromium via Playwright CLI on `http://localhost:3000`)
- **Viewports Checked:** Desktop (`1440x900`), Tablet (`768x1024`), Mobile (`360x844`, `390x844`, `430x932`).
- **Routes Audited Live:** `/`, `/support/urgent`, `/sign-in`, `/get-started`, `/onboarding`, `/verify-email`, `/support`, `/design-system`.
- **Measurements & Interactive Checks:**
  - `0` horizontal overflow (`scrollWidth === innerWidth`) across all tested viewports and routes.
  - Exactly `1` `<main>` landmark on all tested routes (including `/onboarding` and `/verify-email`).
  - `UrgentHelp` header pill = `44px` height on mobile; auth bottom links (`Forgot password?`, `Create account`) = `44px` height; `/onboarding` checkbox rows >= `44px` height (`44px`–`80px`) with divider cleanly above `<legend>`.
  - `UrgentHelp` modal sheet opened and dismissed cleanly via keyboard `Escape`.
  - `/get-started` submission with `AUTH_SIGNUP_ENABLED="false"` rendered a calm `role="alert"` error box (`bg-error-soft`) with zero leaked internals.
  - Dark theme toggle verified visually on desktop (`1440x900`) and mobile (`360x844`).
  - `0` browser console errors across all Playwright sessions.

### Physical Device Pending
- **NOT RUN in this environment:** Real iOS Safari / Android Chrome validation on physical devices, hardware notch/home-indicator `pb-safe` visual clearance, mobile software-keyboard viewport behavior during long journal edits, and hardware mute-switch behavior on Web Audio soundscapes.

### Authenticated Staging Pending
- **NOT RUN in this environment:** Live authenticated interactive testing on `/home`, `/mood`, `/journal`, `/community`, `/support-circles`, `/relax`, `/play`, `/challenges`, `/moderation`, and `/more` against deployed Cloudflare Workers + Supabase (`requires owner-managed staging credentials`; no demo credentials were created or auth bypassed). These workspaces were audited in source, covered by Vitest/`node:test` pure logic suites, and verified via production Next.js + OpenNext compilation.

---

## 4. Safety, Privacy & Configuration Confirmation

- `AUTH_SIGNUP_ENABLED` remains `"false"` in `wrangler.jsonc`; registration stays closed until owner rollout criteria are ready.
- Every primary public and app surface retains quick access to `/support/urgent` and `UrgentHelp`.
- Consent capture, non-clinical disclaimers, account export/deletion safeguards, rate limits, and Supabase RLS / server-side journal encryption remain untouched.
- **Owner Follow-Up Required:** Complete authenticated UX smoke checks on staging (`docs/PHASE-10-STAGING-VERIFICATION.md`) and physical iOS/Android Safari/Chrome spot checks before enabling public sign-up.
