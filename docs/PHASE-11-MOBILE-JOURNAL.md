# Kalma Phase 11 · Prompt 2 — Protect Unsaved Writing During Mobile Navigation

## Summary

Phase 11 Prompt 2 protects unsaved private journal drafts in memory during in-app mobile and desktop navigation without creating browser history traps, blocking urgent support access, or persisting journal text to browser disk (`localStorage`/`sessionStorage`/`IndexedDB`/cookies).

## Protected States & Navigation Paths

### States Protected
`hasUnsavedJournalWork` (`src/lib/navigation-guard.ts`) activates whenever `mode === "edit"` and any of the following hold:
1. **Unsaved body changes** (`status: "unsaved"`, `dirty: true`)
2. **Title-only new draft** (`status: "needs-content"`, `dirty: true` — typing only a title marks the draft dirty in memory without issuing an autosave `POST`)
3. **In-flight `POST` / `PATCH` save** (`status: "saving"`)
4. **Failed save** (`status: "error"` after an unconfirmed `POST` or failed `PATCH`)
5. **Active 409 conflict** (`status: "conflict"`)

### Covered Transitions
- **In-editor Back** ("Back to entry" / "Back to journal")
- **Starting a new entry or opening another entry** when `unsavedWork` is active
- **Mobile bottom navigation (`BottomNav`)**, **desktop sidebar (`SidebarNav`, profile card link)**, and **Kalma header wordmark (`WordmarkLink`)** via `<GuardedLink>` + `NavigationGuardProvider`
- **Browser tab refresh / close (`beforeunload`)** whenever `unsavedWork` is true

### Preserved Standard Browser Behavior (Never Blocked)
`shouldInterceptNavigationClick` preserves:
- Clean navigation (any link when no active unsaved edit exists, and all non-journal screens)
- Modifier-clicks (`metaKey`, `ctrlKey`, `shiftKey`, `altKey`), non-primary mouse buttons, `target="_blank"`, `download`, hashes, external origins, and `tel:` links
- Clicking the active `/journal` tab while already on `/journal`

## Unified Leave Confirmation Behavior

A single accessible Radix `<Dialog>` (`Stay`, `Save and leave`, `Discard`) handles both local editor transitions and guarded `<GuardedLink>` route changes:
- **Stable destination & focus return**: Captures `pendingLeaveDestination` once when opened and ignores duplicate triggers while open or busy. Restores focus cleanly to the triggering element on `Stay` / `Esc` / close.
- **Concurrent confirmation lock**: `leavingBusy` + `leavingBusyRef` prevents double-saves and blocks Esc/backdrop dismissal while saving.
- **Honest `Save and leave`**:
  - `journal-autosave.ts` now awaits an active in-flight `POST` plus any queued follow-up `PATCH` for newer local edits via `activeSavePromise` + `queuedManual`, returning `true` only once the latest revision is confirmed `saved` (`!dirty && status === "saved"`).
  - Remains open with calm inline guidance if a save fails, newer edits arrive mid-save, a `409` conflict is active, or the draft is title-only (explaining the body requirement without discarding the title).
  - Never promises that choosing `Discard` cancels an HTTP request already sent to or received by the server.

## Urgent Help, Sign-Out & React Lifecycle Safety

- **Urgent support remains immediate**: Opening the `Need help now?` bottom sheet (`UrgentHelp`) works directly in-page without touching the draft. When `hasUnsavedChanges` / `unsavedWork` is true, links to `/support`, `/support/urgent`, and the in-editor `Need help now?` footer link use `target="_blank" rel="noopener noreferrer"` so support opens immediately in a new tab while keeping writing intact in the original tab.
- **Explicit sign-out & deletion cleanup**: `SignOutButton` and `AccountPrivacyControls` invoke `clearPrivateStateOnSignOut()` immediately (without modal confirmation delay), disposing timers/listeners, wiping controller draft state, and clearing workspace React state.
- **Account switching**: `JournalWorkspace` is keyed by `current.user.id` in `src/app/(app)/journal/page.tsx`.
- **React unmount/reattachment safety**: `sessionVersion` rejects stale in-flight save results after `loadEntry` or `dispose`; toolbar status keeps error notice brief (`"Not saved yet — draft kept safe."`) while the detailed `<Alert>` handles actionable retry.

## Known Browser Limitations (Intentional Trade-offs)

- **Browser Hardware/OS Back & Forward (`popstate`)**: Kalma intentionally does **not** call `history.pushState` traps or monkey-patch `window.history.pushState` / `replaceState` for Next.js App Router transitions. Because Next.js App Router does not offer a supported cancelable `beforePopState` hook, using the browser's hardware Back or Swipe-Back gesture during an edit will perform a standard browser navigation rather than intercepting history; `beforeunload` still protects tab refresh/close, and in-app UI Back (`Back to journal` / `Back to entry`), bottom nav, and sidebar links all open the unified confirmation dialog.
- **Mobile OS background tab eviction**: If mobile Safari/Chrome terminates a backgrounded tab, unsaved edits remain ephemeral in memory by privacy design (`no localStorage/IndexedDB persistence`).

## Files Changed

- `src/components/app/journal-autosave.ts` — Awaited concurrent `saveNow()` (`activeSavePromise` + `queuedManual`), title-only dirty detection (`needs-content`).
- `src/lib/navigation-guard.ts` *(new)* — Pure dirty-state detection, link-interception filter, and dialog copy rules.
- `src/components/layout/navigation-guard.tsx` *(new)* — `NavigationGuardProvider`, `useNavigationGuard`, and `<GuardedLink>`.
- `src/components/layout/app-shell.tsx`, `app-nav.tsx`, `logo.tsx` — Guarded SPA navigation links inside authenticated shell.
- `src/components/layout/sign-out-button.tsx`, `src/components/app/account-privacy-controls.tsx` — Immediate private draft & state cleanup on sign-out and account deletion.
- `src/components/layout/urgent-help.tsx` — New-tab `/support` and `/support/urgent` links when dirty.
- `src/app/(app)/journal/page.tsx` — User-keyed `<JournalWorkspace key={current.user.id} />`.
- `src/components/app/journal-workspace.tsx` — Guard registration, unified accessible confirmation modal, trigger focus restoration, title-only/in-flight/conflict/error leave handling, and urgent-link protection.
- `src/components/app/journal-autosave.test.ts` — Added title-only draft, concurrent in-flight `POST` + `PATCH` `saveNow()`, and failed follow-up `PATCH` tests (12/12 passing).
- `tests/phase11-mobile-journal.node.ts` *(new)* — Pure guard, copy, controller concurrency, and cleanup tests.

## Verification Results

### Automated Checks (All Passing)
- `npm run typecheck` (`tsc --noEmit`): passed
- `npm run lint` (`eslint .`): passed (0 errors, 0 warnings)
- `npm run test` (`vitest run`): 20 files, 106/106 tests passed (including 12/12 in `src/components/app/journal-autosave.test.ts`)
- `npx --yes tsx --test tests/phase9-pure.node.ts tests/phase10-ux-pure.node.ts tests/phase11-journal-retry.node.ts tests/phase11-mobile-journal.node.ts`: 16/16 tests passed
- `NODE_ENV=production npm run build`: passed
- `NODE_ENV=production npm run cf:build` (`opennextjs-cloudflare build`): passed

### Headless Chromium Browser Checks (`http://localhost:3000`)
- Verified `/design-system`, `/support/urgent`, `/sign-in`, `/`, and unauthenticated `/journal` -> `/sign-in` redirect at `390x844`, `360x844`, and `1440x900`:
  - `0` console errors, `0` console warnings, `0` page errors
  - `0` horizontal overflow at `360px`, `390px`, and `1440px`
  - Single `<main>` landmark; Warm Lantern modal `<Dialog>` and `UrgentHelp` bottom sheet rendered cleanly with `Escape` close

### Untested / Pending Owner Staging & Physical Mobile Checks
Because local workspace environment does not include production/staging Supabase session credentials (`.env.local` is absent; `/journal` redirects unauthenticated requests to `/sign-in`), live interactive authenticated browser execution on `/journal` could not be run locally and remains to be verified on staging/device:
- Physical iOS Safari & Android Chrome soft-keyboard (`100dvh`) interaction with centered leave dialog while editing on `/journal`
- Authenticated live taps on `BottomNav` tabs, `Back to journal`, `Need help now?`, `Save and leave` mid-POST, `Discard`, and `SignOutButton` under network throttling on staging
