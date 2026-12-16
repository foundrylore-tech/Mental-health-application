# KALMA — Production Monitoring & Incident Response (Phase 9)

**Runtime Telemetry Available Today:** Cloudflare Workers Observability (`"observability": { "enabled": true }` in `wrangler.jsonc`) + `GET /api/health` + Cloudflare HTTP error metrics + Supabase Auth/Postgres logs.  
**Third-Party APM Status:** Intentionally minimal — no external error-tracking SDK (e.g., Sentry) is installed today to avoid inadvertent PII/health payload capture unless strictly configured with payload scrubbing.

---

## 1. Privacy-First Logging Policy

Server logs (`console.warn`, `console.error`) MUST **never** capture:
- Passwords, session cookies, Bearer tokens, or password-reset codes.
- Journal titles, journal bodies, IVs, auth tags, `JOURNAL_ENCRYPTION_KEY`, or `JOURNAL_ENCRYPTION_KEY_VERSION` secrets.
- Mood entry values, personal health reflections, or exported JSON payloads.
- Community/Circle report descriptions or unredacted user emails / IP addresses.

Only sanitized structural identifiers (`[health]`, `[account/delete]`, `[rate-limit]`, error message codes, HTTP statuses) are permitted in Worker logs.

---

## 2. Health Checks & Monitoring Targets

| Signal | Source | Normal Baseline | Alert Threshold |
| --- | --- | --- | --- |
| App & RPC Liveness | `GET /api/health` (`Cache-Control: no-store`) | HTTP `200 {"ok":true}` | 2+ consecutive `500`/`503` responses |
| Worker Edge Exceptions | Cloudflare Workers Logs (`wrangler tail`) | `< 0.1%` 5xx rate | Any spike in unhandled 5xx or Hyperdrive timeout errors |
| Auth Availability | Supabase Auth logs (`sign-in`, `sign-up`, `auth/callback`) | Normal 2xx/4xx ratio | Elevated 5xx or callback verification failures |
| Rate-Limit Anomalies | `api_rate_limits` & HTTP `429`/`503` counts | Low isolated 429s, zero 503s | Sustained bursts on `/api/auth/sign-in`, `/api/account/delete`, or `/api/community/reports`, or any `503` rate-limiter outage |
| Database Health | Supabase Dashboard metrics & connection pool | Stable CPU/connections | Connection exhaustion, failed migration checks |

---

## 3. Operational Severity Levels

- **SEV-1 (Critical):** Suspected sensitive data exposure, auth/RLS bypass, journal encryption key compromise, or total production outage. Response: **Immediate (< 15 min triage)**.
- **SEV-2 (High):** Account deletion or export failure (`503`/`500`), broken login/password reset, Hyperdrive/Postgres outage causing fail-closed `503` rejections on rate-limited endpoints, or moderation RPC failure. Response: **< 2 hours**.
- **SEV-3 (Medium):** Single non-critical route defect, UI regression, or localized rate-limit threshold tuning. Response: **Next business day**.

---

## 4. Incident Response Checklists

1. **Data Exposure / RLS Bypass (SEV-1):**
   1. Set `AUTH_SIGNUP_ENABLED="false"` and freeze deployments if active abuse is occurring.
   2. Identify affected table/RPC/route and snapshot Cloudflare + Supabase Postgres logs.
   3. Deploy corrective SQL migration (`BEGIN; ... COMMIT;`) or Cloudflare Worker hotfix.
   4. Assess whether **Sensitive Personal Information** was exposed; if triggered under **NPC Circular No. 16-03**, notify the Philippine National Privacy Commission (`breach@privacy.gov.ph`) and affected users within **72 hours**.
2. **Authentication Compromise (SEV-1):**
   1. Revoke affected user sessions via Supabase Admin Auth and force password reset.
   2. Rotate `SUPABASE_SERVICE_ROLE_KEY`, `RATE_LIMIT_SECRET`, and any legacy `BETTER_AUTH_SECRET` if server credentials are suspected.
   3. Audit `user_access` roles (`admin`/`moderator`) for unauthorized privilege changes.
3. **Encryption-Key Compromise (SEV-1):**
   1. Generate a new 32-byte key (`JOURNAL_ENCRYPTION_KEY_VERSION="vNext"`), add previous key into `JOURNAL_ENCRYPTION_KEYS_JSON`, and update Cloudflare Worker secrets immediately.
   2. Schedule controlled background re-encryption job if compromise requires retiring old key completely (never delete the old key before rows are migrated or backups expire).
4. **Database Unavailability / Migration Failure (SEV-1/2):**
   1. Halt writes or surface graceful fallback; verify `SUPABASE_URL`, `HYPERDRIVE`, and `/api/health`.
   2. Roll back additive SQL changes only via pre-reviewed inverse script or restore from staging-verified snapshot.
5. **Moderation Abuse (SEV-2):**
   1. Revoke moderator role in `public.user_access` via privileged admin SQL.
   2. Inspect immutable `moderation_actions` & `support_circle_actions` logs; restore wrongly hidden content cleanly via `restore_content`.
6. **Deployment Failure (SEV-2):**
   1. Roll back Cloudflare Workers version via `wrangler rollback` (or Cloudflare Dashboard Deployments).
   2. Verify `/api/health` returns `200` and smoke-test `/`, `/support/urgent`, `/sign-in`.
