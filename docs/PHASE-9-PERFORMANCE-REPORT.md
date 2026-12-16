# KALMA — Performance Optimization Report (Phase 9)

**Target Runtime:** Cloudflare Workers (`@opennextjs/cloudflare` `1.21.0`) + Mobile Chrome (`360px`–`430px`) & Desktop Chrome  
**Measurement Date:** `2026-12-15`

---

## 1. Architecture & Bundle Characteristics Observed

1. **Self-Hosted Variable Fonts (`@fontsource-variable/fraunces`, `@fontsource-variable/inter`):** Eliminates external Google Fonts network round-trips and reduces font-swap CLS on slow mobile connections.
2. **Zero Heavy Third-Party Runtime SDKs:** No analytics trackers, ad tags, WebGL engines, or external audio/video players are loaded on landing or app routes.
3. **Interactive Relax / Play Resource Hygiene:**
   - `MindfulnessSession`, `BreathingExercise` / timer controls clean up intervals on unmount/pause.
   - `SoundscapePlayer` (`src/components/app/soundscape-player.tsx`) synthesizes calm ambient audio cleanly using Web Audio API nodes without external MP3 streaming bloat, with proper cleanup on stop/unmount.
   - `DigitalColoring` and mini-games (`MemoryMatchGame`, `PatternPuzzleGame`) operate purely client-side with small state footprints and memoized deterministic engines (`src/lib/play/games.ts`).
4. **Pagination & Query Efficiency:**
   - Community feed (`get_community_posts_feed`) and comments (`get_community_comments_page`), Circle feeds (`get_circle_posts_feed`), Mood history, Journal list, and Account Export queries enforce bounded `.limit(...)` caps (`15`–`30` per feed page; up to `500`–`1000` on export) and use dedicated PostgreSQL B-tree indexes (`user_created_idx`, `post_created_idx`, `circle_created_idx`).
5. **Production Build Output (`NODE_ENV=production npm run build` & `npm run cf:build`):**
   - Static generation prerendered **28 routes** (`/`, `/about`, `/design-system`, `/forgot-password`, `/get-started`, `/legal/*`, `/sign-in`, `/support`, `/support/urgent`, etc.) as static assets in `.open-next/assets`.
   - Dynamic routes (`/api/*`, `/home`, `/mood`, `/journal`, `/community`, `/support-circles`, `/more`) compile into `.open-next/worker.js` cleanly with `0` bundler errors.

---

## 2. Core Web Vitals & Evidence Classification

| Metric | Target | Observed Status (`2026-12-15`) | Evidence Classification |
| --- | --- | --- | --- |
| **LCP** (Largest Contentful Paint) | `<= 2.5s` | Hero (`/`), `/support/urgent`, `/sign-in`, and `/legal/*` prerender statically with inline CSS + local variable fonts and SVG lantern art (no large hero raster download) | **Static Build Verified**; exact mobile-device field/Lighthouse timing **Not Verified Live** |
| **INP** (Interaction to Next Paint) | `<= 200ms` | Lightweight React 19 client boundaries; theme switch & mobile menu drawer respond instantaneously in headless Chromium checks | **Lab Inspection Verified**; real mid-range Android RUM field telemetry **Not Verified Live** |
| **CLS** (Cumulative Layout Shift) | `<= 0.1` | Fixed header height, explicit aspect geometry on hero lantern graphic, local bundled fonts, and zero layout-shifting banners (`0` overflow at `360px`/`390px`/`430px`/`1440px`) | **Lab Chromium Verified**; production CrUX/RUM **Not Available Yet** |

*Honest Disclosure:* No production traffic telemetry or real mid-range physical Android Chrome DevTools trace was captured in this headless container. Do not claim verified production Core Web Vitals until production/staging traffic and mobile device profiling run.
