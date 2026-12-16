# KALMA — Accessibility Audit Report (WCAG 2.2 AA Target — Phase 9)

**Audit Date:** `2026-12-15`  
**Methodology:** Full component source audit + automated DOM/interactive verification in headless Chromium (`playwright-cli`) at desktop (`1440x900`) and mobile (`360x844`, `390x844`, `430x932`), Light & Dark ("Evening") themes, mobile menu drawer focus/navigation, and `prefers-reduced-motion: reduce`.

---

## 1. Accessibility Remediations Implemented in Phase 9

1. **Touch-Target Sizing (`>= 44x44px` for Interactive Controls):**
   - Upgraded interactive buttons and links below `44px` (`min-h-9` -> `min-h-11`, `size-8`/`size-9` -> `size-11`) across:
     - **Relax & Play:** `src/components/app/mindfulness-session.tsx`, `src/components/app/soundscape-player.tsx`, `src/components/app/memory-match-game.tsx`, `src/components/app/pattern-puzzle-game.tsx`, `src/components/app/digital-coloring.tsx`.
     - **Community & Support Circles:** `src/components/app/community-workspace.tsx`, `src/components/app/community-post-card.tsx`, `src/components/app/support-circles-directory.tsx`, `src/components/app/support-circle-workspace.tsx`, `src/components/app/support-circle-post-card.tsx`, `src/components/app/support-circle-moderation-panel.tsx`, `src/components/app/support-circle-create-form.tsx`.
     - **Mood Check-in & Privacy Controls:** `src/app/(app)/mood/page.tsx`, `src/components/app/account-privacy-controls.tsx`.
2. **Semantic Pattern Puzzle Grid:**
   - Changed `PatternPuzzleGame` (`src/components/app/pattern-puzzle-game.tsx`) puzzle preview container from `role="img"` (which hid child semantics) to `role="group"` with explicit per-cell `aria-label` descriptions so screen readers can announce each tile's state accurately.
3. **Digital Coloring Keyboard Focus Visibility:**
   - Enhanced SVG keyboard focus stroke and focus-visible outline clarity in `src/components/app/digital-coloring.tsx` so keyboard-only users navigating SVG regions see clear non-color-only focus indication.
4. **Dead-Link Removal:**
   - Replaced all 6 links pointing to dev-only `/preview/home` (which triggers HTTP 404 in production) across `support/page.tsx`, `hero.tsx`, `final-cta.tsx`, `auth-placeholder.tsx`, and `coming-soon.tsx`.

---

## 2. Verified Interactive & Structural Controls

| Area | Controls Checked | Verification Method | Result |
| --- | --- | --- | --- |
| Landmarks & Skip Links | `<a href="#main-content">Skip to main content</a>`, `<header>`, `<nav>`, `<main>`, `<footer>`, single `<h1>` | Headless Chromium Accessibility Snapshot across `/`, `/support`, `/support/urgent`, `/sign-in`, `/get-started`, `/legal/*` | **Passed** |
| Dialogs & Mobile Drawer | Radix Dialog / Menu drawer (`aria-hidden` background inertness, focus inside active menu, `menuitemradio` theme states) | Chromium snapshot after opening mobile drawer on `390x844` | **Passed** |
| Reduced Motion | `prefers-reduced-motion: reduce` media query respect in `globals.css` and calm UI animations | Chromium `emulateMedia({ reducedMotion: "reduce" })` | **Passed** |
| Color Modes | Light & Dark ("Evening") palette contrast & readability across hero, urgent cards, crisis hotline chips | Visual inspection of `r1-desktop-home.png`, `r1-desktop-urgent.png`, `r1-desktop-dark.png`, `r1-mobile-home.png`, `r1-mobile-urgent.png` | **Passed** |
| Account Deletion Status | `?deleted=1` banner uses `role="status"` on `/sign-in` | Chromium snapshot at `/sign-in?deleted=1` | **Passed** |

---

## 3. Honest Disclosure & Unresolved / Unverified Accessibility Items

1. **Authenticated Interactive Views Not Live-Exercised in Chromium:** `/mood` history chart (`mood-history-chart.tsx`), `/journal` autosave editor, `/relax/*`, `/play`, `/community`, and `/support-circles` interactive controls were verified by source inspection, unit/integration tests, and `build`/`lint`, **not** clicked interactively inside a live authenticated Chromium session (no test user credentials in sandbox).
2. **Physical Screen-Reader Assistive Technology Testing Pending:** Live manual walkthroughs using NVDA (Windows), VoiceOver (iOS/macOS), and TalkBack (Android) on a physical touch device remain **Not Verified** and should run during staging QA before launch.
3. **Inline Text Links:** Inline prose links (e.g., source citation links inside `/support` paragraphs) intentionally remain `< 44px` tall per WCAG 2.2 SC 2.5.8 inline exception.
