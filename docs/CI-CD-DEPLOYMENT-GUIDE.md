# KALMA — CI/CD & Deployment Readiness Guide (Phase 9)

**Workflow File:** `.github/workflows/ci.yml`  
**Deployment Target:** Cloudflare Workers (`wrangler.jsonc` — `mental-health-application`)

---

## 1. Automated CI Gates (`.github/workflows/ci.yml`)

Triggered on every `pull_request` and `push` to `main` with least-privilege `permissions: contents: read` and zero deployment secrets:

1. **Frozen Dependencies:** `bun install --frozen-lockfile` using `bun.lock` (repo package lockfile; zero `package-lock.json` is committed, so CI uses `bun install --frozen-lockfile` instead of `npm ci`).
2. **Type Safety:** `npm run typecheck` (`tsc --noEmit`).
3. **Static Analysis:** `npm run lint` (`eslint .`).
4. **Vitest Integration & Security Tests:** `npm run test` (`17` suites, `83` tests).
5. **Node Native Pure Logic & Security Tests:** `npx --yes tsx --test tests/phase9-pure.node.ts` (`6` suites).
6. **Production Next.js Build:** `NODE_ENV=production npm run build`.
7. **Cloudflare OpenNext Bundle Build:** `NODE_ENV=production npm run cf:build` (outputs `.open-next/worker.js` and `.open-next/assets`).
8. **Dependency Audit Gate:** `bun audit --audit-level=high`.
9. **Migration & Hardcoded Secret Guard:** Verifies `docs/supabase-rls-schema.sql` and `docs/supabase-post-phase8-fixes.sql` exist and fails if `SUPABASE_SERVICE_ROLE_KEY` literals appear in `src/`.

*Separation of Duties:* `.github/workflows/ci.yml` performs **verification only** and intentionally does **not** run `drizzle-kit migrate` or deploy automatically to production.

---

## 2. Strict Environment Isolation (Local vs. Staging vs. Production)

- Never reuse local/staging `SUPABASE_SERVICE_ROLE_KEY`, `JOURNAL_ENCRYPTION_KEY`, `BETTER_AUTH_SECRET`, or `RESEND_API_KEY` values in production.
- Never prefix server secrets with `NEXT_PUBLIC_*`. Only `NEXT_PUBLIC_SITE_URL` (and public Supabase URL/anon config when explicitly public) belong in client-readable vars.
- `.gitignore` excludes `.env`, `.env.local`, `.next`, `.open-next`, `.wrangler`, `.dev.vars*`, `*.tsbuildinfo`.

---

## 3. Required Cloudflare Worker Secrets & Vars Checklist

| Variable | Location | Secret? | Status / Notes |
| --- | --- | --- | --- |
| `SUPABASE_URL` | Cloudflare Secret / Env | Env | Must match target environment project |
| `SUPABASE_ANON_KEY` | Cloudflare Secret / Env | Scoped Public Key | Must match target environment project |
| `SUPABASE_SERVICE_ROLE_KEY` | **Cloudflare Secret (`wrangler secret put`)** | **Yes (Critical)** | Required for `/api/account/delete` (`auth.admin.deleteUser`) & full column-restricted social export |
| `JOURNAL_ENCRYPTION_KEY` | **Cloudflare Secret** | **Yes (Critical)** | Exactly 32 bytes (64 hex or 44 base64 chars); distinct per env |
| `JOURNAL_ENCRYPTION_KEY_VERSION` | Cloudflare Env / Var | No | Default `v1`; align with key vault |
| `JOURNAL_ENCRYPTION_KEYS_JSON` | **Cloudflare Secret** | **Yes** | Optional JSON keyring for historical key versions during rotation |
| `AUTH_SIGNUP_ENABLED` | `wrangler.jsonc` `vars` | No | **LAUNCH BLOCKER:** `wrangler.jsonc` line 22 currently contains `"true"`. Set to `"false"` before deployment until all release gates pass (`wrangler.jsonc` was left untouched per `AGENTS.md` Rule 2) |
| `NEXT_PUBLIC_SITE_URL` | `wrangler.jsonc` `vars` | No | `https://mental-health-application.kcom.workers.dev` |
| `EMAIL_FROM` / `RESEND_API_KEY` | `wrangler.jsonc` / Secret | Secret (`RESEND_API_KEY`) | Verify sending domain before production emails |
| `HYPERDRIVE` (`7b229...`) | `wrangler.jsonc` `hyperdrive` | Binding | Ensure `public.api_rate_limits` table exists in target Postgres |
| `NEXT_INC_CACHE_R2_BUCKET` | `wrangler.jsonc` `r2_buckets` | Binding | Bound for OpenNext ISR/cache |

---

## 4. Production Deployment Procedure (Manual Operator Approval Only)

1. Confirm all `BLOCKED` and `PENDING EXTERNAL APPROVAL` items in `docs/PRODUCTION-READINESS-CHECKLIST.md` are resolved.
2. Confirm `"AUTH_SIGNUP_ENABLED": "false"` until controlled beta/launch is explicitly authorized.
3. Run staging database migration verification (`docs/PRODUCTION-DATABASE-MIGRATION-PLAN.md`) and two-user E2E suite.
4. Set all Cloudflare Worker secrets via `wrangler secret put` and push/merge approved PR to `main` so Cloudflare Workers Builds deploys via `npx opennextjs-cloudflare build` && `npx opennextjs-cloudflare deploy`.
5. Immediately validate `GET /api/health`, security headers, `/support/urgent`, and one test sign-in smoke flow.
