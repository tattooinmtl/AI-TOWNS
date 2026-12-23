# Changelog

## 0.4.2 — 2026-12-23 — Top-bar title shows version; drop "100-YR CHRONICLE" tag

- **UI**: top-left brand title changed from `AI TOWNS • 100-YR CHRONICLE`
  to `AI TOWNS v0.4.2`. No other copy (hint line, recap view) touched.
- Carries all fixes from 0.4.1.

### Open / known gaps
- Hint line still says "save past 100-year runs" and the end-of-run recap
  still labels itself "Era Chronicle". Not touched — out of scope for this
  task. Say the word if you want those renamed too.
- Version string is a hardcoded literal in `src/ui.ts`. Next version bump
  will need to update `package.json` AND `src/ui.ts`.

## 0.4.1 — 2026-12-23 — Fix Vercel serverless crash & harden crypto guards

- **Fix**: `server/db.ts` no longer tries to import experimental `node:sqlite` on
  Vercel. When running under `VERCEL=1` without `DATABASE_URL` /
  `DATABASE_URL_POOLED` / `POSTGRES_URL`, the DB layer now throws a clear,
  actionable error instead of causing `FUNCTION_INVOCATION_FAILED`. SQLite
  remains available for local dev.
- **Security**: `server/crypto.ts` now refuses to run on Vercel without a real
  `APP_ENCRYPTION_SECRET` of at least 16 characters. Removes the previous
  dev-only fallback that could, in an unconfigured prod environment, sign
  sessions and encrypt vault entries with a predictable constant.
- **Diag**: `/api/health` now includes an `env` block reporting *presence*
  (names only, never values) of `DATABASE_URL` and `APP_ENCRYPTION_SECRET`,
  the detected runtime (`vercel` | `local`), and a single `ready` flag — so
  misconfiguration can be diagnosed without exposing secret material.

### Open / known gaps
- Live Vercel verification not run in this session (no Vercel MCP access).
  After deploy, call `GET https://ai-towns.vercel.app/api/health` and confirm
  `env.ready === true`. If `hasDatabaseUrl` or `hasAppEncryptionSecret` is
  false, set the missing env var in the Vercel project.
- `node:sqlite` is still experimental; local-dev users on Node < 22.5 may need
  `--experimental-sqlite` or to set `DATABASE_URL` to a local Postgres.
