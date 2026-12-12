# Kalma — Phase 2 Implementation Report

Scope: design system, visual identity, responsive app shell, public pages, support pages, static placeholders, migration groundwork. **No authentication, database tables, persistence or messaging were built.**

## 0. Discoveries you should know about

1. **`docs/PHASE-1-PRODUCT-FOUNDATION.md`, `src/app/design-system/page.tsx` and the "existing Phase 1 tokens" did not exist** in the repository — it was the unmodified starter. I therefore created the Phase 1 document (reconstructed from the brief; flagged as such inside the file) and built the token system and design-system page from scratch using the palette you specified. If an original Phase 1 document exists elsewhere, please compare and reconcile.
2. The starter homepage queried PostgreSQL and `src/db/index.ts` threw at import without `DATABASE_URL`. Both were changed so static pages and `next build` work with no database.
3. **Crisis contacts.** I verified two listings against sources (checked 2026-12-12 per the sandbox clock) and marked everything else *pending*:
   - **Emergency 911** — Emergency 911 National Office, <https://e911.gov.ph/emergency-hotline-numbers/>
   - **NCMH Crisis Hotline** (1553; 1800-1888-1553; 0919-057-1553; 0917-899-8727; 0966-351-4518) — <https://ncmh.gov.ph/contact-us/> and the DOH/PIA notice <https://pia.gov.ph/news/luzon/doh-mental-health-programs-crisis-hotlines-available-this-undas/> (the "24/7" description is attributed to DOH/PIA, not asserted by Kalma).
   - Hopeline PH, In Touch and local hotlines appeared only in secondary sources (news/reddit/city page) → **not published**; shown as "pending verification".
   - This verification was desk research by the development team. **A human on the Kalma team should re-verify all numbers before launch** and on a schedule.

## 1. Completed implementation

- Design tokens (light "Warm Paper" + dark "Evening"), typography, radii, shadows, motion — in `src/app/globals.css`.
- 17 UI components in `src/components/ui/` (Button, IconButton, Card, Input, Textarea, Chip, Badge, Avatar, Tabs, DropdownMenu, Dialog, BottomSheet, Toast, Alert, Skeleton, EmptyState, ContentWarning).
- Theme system: toggle/menu/selector, persisted, system-aware, no flash.
- Responsive shell: bottom nav (5 items) + header on <1024px; sidebar on ≥1024px; persistent **Need help now?** sheet.
- Public landing page (all 7 requested sections), `/about`, sign-in / get-started placeholders.
- `/preview/home` development preview with mock content; placeholders for Community, Relax, Journal; More (working theme selector, links, "later phases" list).
- `/support` and `/support/urgent` (static, database-independent), four legal pages (labelled drafts), `/design-system`.
- 404, error boundary, app loading state.
- Drizzle/migration groundwork.

## 2. New and modified files

**Modified:** `src/app/globals.css`, `src/app/layout.tsx`, `src/db/index.ts`, `src/db/schema.ts`, `package.json`/`package-lock.json` (dependencies only, via npm).
**Removed:** `src/app/page.tsx` (starter, replaced by `src/app/(public)/page.tsx`), `drizzle.config.json` (replaced by `drizzle.config.ts`).
**Added:**
- `docs/PHASE-1-PRODUCT-FOUNDATION.md`, `docs/PHASE-2-IMPLEMENTATION-REPORT.md`
- `drizzle.config.ts`, `drizzle/.gitkeep`, `src/db/modules/.gitkeep`, `.env.example`, `.gitignore`
- `src/lib/{cn,theme,theme-script,navigation,support-resources}.ts`, `src/content/legal.ts`
- `src/components/ui/*` (17 components + `field.tsx` helper)
- `src/components/layout/{app-shell,app-nav,logo,urgent-help,theme-menu,page-header,container}.tsx`
- `src/components/marketing/{site-header,site-footer,hero,lantern-art,how-it-works,core-experience,safety-trust,final-cta,auth-placeholder}.tsx`
- `src/components/app/{mood-checkin,coming-soon}.tsx`, `src/components/support/resource-card.tsx`, `src/components/design-system/gallery.tsx`
- Routes: `src/app/(public)/{layout,page}.tsx`, `about`, `sign-in`, `get-started`, `support`, `support/urgent`, `legal/[slug]`, `design-system`; `src/app/(app)/{layout,loading}.tsx`, `preview/home`, `community`, `relax`, `journal`, `more`; `src/app/{not-found,error}.tsx`, `src/app/icon.svg`.

## 3. Design system

**Rule:** components use semantic tokens (`bg-canvas`, `text-ink`, `border-line`, `bg-primary-soft` …), never raw hex. Dark mode overrides the same variables under `.dark`.

| Group | Tokens (light → dark) |
| --- | --- |
| Surfaces | canvas `#FAF7F2`→`#17161C`; surface `#FFFFFF`→`#201F27`; sunken `#F3EEE6`→`#121116`; raised `#FFFFFF`→`#2A2933` |
| Text | ink `#2B2723`→`#EDEAF2`; ink-soft `#57504A`→`#BCB8C9`; ink-faint `#6B6358`→`#9B97AD` |
| Lines | line `#E7DFD3`→`#34323F`; line-strong (control borders, ≥3:1) `#8C8374`→`#78748C` |
| Primary | `#2F6F68`→`#6FB8AD`; soft `#DCEBE8`→`#1F3A38`; ink for text on soft; on-primary |
| Accents | lavender `#6D62A8` (Circles) · apricot `#B5622E` (Play) · sky `#3E7494` (Community) · moss `#5D7A3A` (Journal) — each with `-soft` and `-ink` |
| Status | success, warning, error (+ soft/ink). **urgent** `#B0392F` (+soft/ink/on-urgent) is for urgent-help surfaces only |

Because accent colors like apricot fail 4.5:1 as small text on their soft backgrounds, each accent has a darker `-ink` variant for text.

- **Typography:** Fraunces Variable (display/emotional headings: `font-display`), Inter Variable (UI). Scale: `text-display`, `text-h1`, `text-h2`, `text-h3` (fluid `clamp`, in rem so 200% text-resize works), body 16px, small 14px, caption 12px. System-font fallbacks defined.
- **Spacing:** Tailwind's 4px scale. **Radii:** `rounded-control` 12px, `rounded-card` 20px, `rounded-sheet` 24px, pill. **Shadows:** `shadow-xs/card/lift/sheet` (warm; heavier in dark).
- **Controls:** buttons 40/44/48px high; icon buttons 44px; inputs 48px; chips 44px; all with visible focus rings (`--color-focus`, 2px, offset 2px).
- Live reference: `/design-system` (noindex).

## 4. Route map

| Route | Type | Notes |
| --- | --- | --- |
| `/` | Static | Landing |
| `/about` | Static | |
| `/sign-in`, `/get-started` | Static | Non-functional placeholders ("coming in a later phase") |
| `/support`, `/support/urgent` | Static | No DB, no auth |
| `/legal/terms`, `/privacy`, `/community-guidelines`, `/disclaimer` | Static (SSG) | Labelled drafts; unknown slugs → 404 |
| `/preview/home` | Static | Development preview, mock data |
| `/community`, `/relax`, `/journal` | Static | "Coming in a future phase" |
| `/more` | Static | Theme selector works; rest are links/status |
| `/design-system` | Static | noindex |
| `/api/health` | Dynamic | Pre-existing; checks the DB |

## 5. Component inventory

`Button` (primary/secondary/soft/ghost/urgent × sm/md/lg, loading, disabled) · `IconButton` (required `label`) · `Card` (+Header/Title/Description/Content/Footer; default/flat/sunken/tinted × tones) · `Input`, `Textarea` (label, hint, error wired by `aria-describedby`/`aria-invalid`) · `Chip` (toggle with `aria-pressed`) · `Badge` · `Avatar` (initials only) · `Tabs` (Radix) · `DropdownMenu` (Radix) · `Dialog` (Radix) · `BottomSheet` (Radix dialog, safe-area aware) · `Toast` (Radix, `useToast`) · `Alert` · `Skeleton` · `EmptyState` · `ContentWarning` (content not rendered until revealed).
Layout/product: `AppShell`, `BottomNav`, `SidebarNav`, `UrgentHelp`, `ThemeToggle/ThemeMenu/ThemeSelector`, `PageHeader`, `Container`, `SiteHeader`, `SiteFooter`, `ResourceCard`, `MoodCheckin`, `ComingSoon`, `LanternArt`.

## 6. Theme implementation

- Class strategy: `html.dark` + `color-scheme`. Tailwind `dark:` variant = `@custom-variant dark`.
- Preference `light | dark | system` in `localStorage["kalma-theme"]`; `system` follows `prefers-color-scheme` live.
- **No flash:** a tiny static inline `<script>` in `<head>` (`src/lib/theme-script.ts`) sets the class before first paint. Verified in the built HTML: it is emitted raw and inline. `suppressHydrationWarning` on `<html>` covers the pre-hydration class.
- `src/lib/theme.ts` is a small external store consumed with `useSyncExternalStore`; sun/moon icons swap by CSS, so no hydration mismatch. Storage failures degrade gracefully.
- `theme-color` meta is set for both schemes.

## 7. Responsive behavior

- **<1024px:** sticky header (wordmark, *Need help now?* pill, theme menu) + fixed bottom nav: Home, Community, Relax, Journal, More (64px tall items, safe-area padding, `viewport-fit=cover`). Content padded to clear the bar.
- **≥1024px:** 256px sidebar (brand, nav, "Help & account", urgent-help block, sample profile entry, theme menu); shell max-width 1120px; feed/reading columns ≈672px; Home uses a purposeful 5-column desktop grid instead of stretched mobile cards.
- Landing: two-column hero ≥1024px; header collapses to a menu below 1024px (theme and auth links inside the menu).

## 8. Accessibility measures

Semantic landmarks, skip link, one `h1` per page, labelled sections; Radix focus trapping, Esc, focus return; native radio inputs for mood and theme selection; `aria-current`, `aria-pressed`, `aria-expanded`; visible focus; errors announced with `role="alert"`; 44px targets; reduced-motion CSS; rem-based type; non-color status cues (icons/text); external links announce "opens in a new tab"; decorative art `aria-hidden`.

## 9. Database & migration groundwork

- `drizzle.config.ts` reads `DATABASE_URL` from `.env.local`/`.env` — **no credentials in code**. Output dir `./drizzle`. `strict: true`.
- `src/db/schema.ts` is the single entry point (currently empty by design); future modules live in `src/db/modules/` and are re-exported from it.
- `src/db/index.ts` is lazy: nothing reads `DATABASE_URL` or connects until the first query; `import { db } from "@/db"` still works. Added `getDb()`/`getPool()`.
- No domain tables created.
- **Workflow** (production uses migrations, not `push`):
  ```bash
  # after editing src/db/schema.ts / modules
  npx drizzle-kit generate --name <describe_change>   # writes SQL to ./drizzle (commit it)
  # review the generated SQL, then apply:
  npx drizzle-kit migrate                              # needs DATABASE_URL
  ```
  I did not add `package.json` scripts for these (dependency-only edits); say the word and I'll add `db:generate` / `db:migrate`.

## 10. Dependencies added

| Package | Purpose |
| --- | --- |
| `@radix-ui/react-dialog`, `-dropdown-menu`, `-tabs`, `-toast` | Accessible primitives (focus trap, roving focus, announcements) |
| `lucide-react` | Consistent icons (tree-shaken) |
| `class-variance-authority`, `clsx`, `tailwind-merge` | Variant API and class merging |
| `@fontsource-variable/inter`, `@fontsource-variable/fraunces` | Self-hosted fonts (no third-party font requests; subsets load by `unicode-range`, `font-display: swap`) |

`npm audit --omit=dev`: 0 vulnerabilities. (`npm install` reported 13 issues in the full tree; they are in dev tooling and were not changed.)

## 11. Commands executed and actual results

| Command | Result |
| --- | --- |
| `npx next typegen` | Passed |
| `npm run typecheck` | Passed (no errors) |
| `npm run lint` | Passed (no warnings/errors) |
| `npm run build` with `.env` removed and `DATABASE_URL` unset | **Passed** — 19 static pages generated, no DB access |
| `next start` smoke test | All 16 page routes returned 200 (plus `/api/health`); `/legal/nope` returned 404 |
| Headless Chromium (Playwright, installed in `/tmp`, not part of the project) at 360, 390, 430, 768, 1024, 1440px × light & dark × 9 routes | No horizontal overflow; correct theme class on every load; **0 axe-core violations** (WCAG 2.0/2.1/2.2 A/AA rule tags, incl. color contrast, run at 390 and 1440); 0 console errors/warnings |
| Scripted interaction checks | Urgent sheet opens, traps focus, closes on Esc, returns focus; its links navigate; mood validation, selection, reply and toast work; theme choice persists across reload; bottom nav has 5 items, active state correct, 64px high; reduced-motion shortens animation; sidebar visible at 1024px; no overflow at 640px width |
| Final validation sequence (`typegen`, `tsc`, `npm run build`, `build_and_start`) | See the end of the hand-off message |

**Not done / not claimed:** no manual testing on real devices or with a real screen reader (VoiceOver/TalkBack/NVDA); automated axe checks do not cover everything in WCAG; no Lighthouse/real-device performance measurement; keyboard behavior was verified for the sheet and by Radix defaults, not exhaustively on every page.

## 12. Remaining limitations

- Crisis contacts need human re-verification; the professional directory is intentionally empty ("pending").
- Legal pages are drafts without legal review; minimum age, governing law, DPO details and retention are placeholders.
- The sample "Quiet Willow" profile, topics and suggestion are mock content and are labelled so.
- Fraunces is upright only (no italic) to keep font weight down; Fraunces' optical-size axis is not used.
- Bottom sheet has no drag-to-dismiss (close button, Esc, overlay click only).
- `/api/health` still checks the database, as before (needed by the platform health check).
- Support Circles and Play have no navigation entries yet (they are listed as "later phases" on More) to avoid dead links.
- The header "Sign in"/"Get started" lead to explanatory placeholder pages.

## 13. Recommended next phase

**Phase 3 — Authentication & pseudonymous identity:** choose the auth approach (server sessions vs. provider), first migration (`users`, `sessions`, roles), pseudonym selection and onboarding with consent, rate limiting/CSRF, account security, and role-based route protection that replaces `/preview/home` with the real Home. Before Phase 3: have someone re-verify the hotline data and decide on minimum-age policy, since they affect onboarding.

*Phase 2 is complete. I'm waiting for your review before starting Phase 3.*
