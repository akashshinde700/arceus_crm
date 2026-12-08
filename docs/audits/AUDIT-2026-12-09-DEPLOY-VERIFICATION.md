# Arceus CRM — Full test, deploy and production audit (2026-12-09)

Follow-up to [AUDIT-2026-12-08-MASTER.md](AUDIT-2026-12-08-MASTER.md). That audit
ended with **"CONDITIONAL — do not deploy as-is"** and six conditions. This
round closes them and records what was executed, not inferred.

Base: `main` at `dcb460d` (PRs #6–#14, 27 commits) + the fixes below.

## 1. Pre-deploy conditions from the master audit

| # | Condition | Result |
|---|---|---|
| 1 | Apply the 3 audit indexes on the live DB | Applied by the deploy's `prisma db push` (additive only; no `--accept-data-loss`). Verified in §5. |
| 2 | `CRM_API_SECRET` + webhook secrets in prod | `CRM_API_SECRET` present (presence checked, value never printed). Email/Meta webhooks now fail closed (503) without their secrets; nginx logs show **0** calls to either in Dec 4–8 and no Meta leads in 30 days, so nothing breaks. WhatsApp webhook auth unchanged. |
| 3 | `npm run build` + `npm test`; add the build to CI | Done. CI now runs `npm run build` (verified to build with no DB env). |
| 4 | e2e on a DB-backed env + REP-role flows (deals / emails / WhatsApp) | Done — Playwright full suite + a new auth-on REP-role check (§2). |
| 5 | Owner decisions (S11, global notifications) | Still open — owner decision (§7). |
| 6 | Self-hosted fonts visual parity | Checked on production after deploy (§5). |

## 2. Verification executed locally

| Check | Result |
|---|---|
| `npm ci` | 539 packages |
| `tsc --noEmit` | 0 errors |
| `eslint .` | 0 problems |
| Unit tests (`npm test`) | 162/162 on the pulled code → **172/172** after this round (+3 AI-agent, +7 proxy) |
| `npm audit` | 0 vulnerabilities |
| Playwright e2e, first run (pulled code) | 77 passed, **1 failed**, 1 skipped (5.4 min). Failure = `audit-followup-ai.spec.ts:50` → root cause **F1** (real bug, not flake) |
| Playwright e2e, final run (all fixes) | **78 passed, 0 failed, 1 skipped** (4.1 min). The skip is data-dependent: `crm.spec.ts:170` needs scrape history in the DB |
| REP-role check, auth **on** (`tests/integration/member-roles.mjs`) | dev server: 31/32 → found **F2**; after fix, on the **production standalone build**: **34/34** |
| Production build | 2 Turbopack warnings → **0** after **F3**; CI-style build without `DATABASE_URL`: OK |

The REP-role check covers: anonymous 401/redirect, wrong secret/password 401,
admin-only routes refuse a REP (settings, team, self-promotion, editing a
teammate, autopilot health), deal rules (no assigning to others, self-assign on
create, no reassign/delete, stage validation, teammate's deal = 404),
WhatsApp campaign refused without the REP's own number (409, nothing sent),
campaigns/follow-ups/lead-groups pinned to the REP's own records, and the
removed-member lockout (API 401 + cookie cleared, page → `/login`, no loop).

## 3. Findings and fixes

### F1 — AI agents stuck at 0 tasks (High, live in production)
`src/lib/ai-agents.ts`: Riya (SDR) took the top 5 hot NEW leads and Arjun the
8 quietest leads, **then** skipped those with a pending follow-up. Once the
first N held open tasks, every run created 0 tasks.
Production evidence: 97 hot NEW leads; the top 5 all hold a pending Riya task;
**89** hot leads never got a first-call task.
Fix: exclude leads with a PENDING follow-up inside the query.
`tests/unit/ai-agents-pending.test.ts` fails 2/3 on the old code, passes 3/3.
Effect in production (`aiAgentsAutoRun` is ON): after the morning digest Riya
queues up to 5 first-call tasks a day, on the lead owner.

### F2 — Removed member kept API access for up to 30 days (Medium-High, security)
The auth middleware only checked the cookie signature. A deleted or
deactivated member's cookie stays validly signed for 30 days, and routes such
as `GET /api/contacts` do not re-check the member, so an offboarded caller
could keep reading the lead book.
Fix: `src/middleware.ts` → `src/proxy.ts` (the Next 16 name; Node.js runtime)
with a member lookup cached for 30 s. Gone/inactive member → API 401 +
cookie cleared; pages → `/login` (no redirect loop). A DB error fails open:
no route can read data without the DB either, and a DB blip must not sign
the whole team out. `tests/unit/proxy-session.test.ts` 7/7.

### F3 — Every release shipped the whole project folder (Medium, data hygiene)
Two dynamic file paths in `src/lib/maintenance.ts` (SQLite backup code) made
Turbopack trace the whole project into `.next/standalone`, which the deploy
script uploads as is. Earlier release folders on the server therefore held
copies of untracked local files (office spreadsheets, local deploy tooling and
logs, `src/`, `tests/`, `docs/`, local DB backups).
**Not web-reachable**: every such path returns 404 over HTTPS (checked with
HEAD requests, nothing downloaded).
Fix: `turbopackIgnore` on those paths + `outputFileTracingExcludes` backstop in
`next.config.ts`. The artifact now holds only `.env` (Next's documented copy;
the deploy writes the production one), `.next`, `node_modules`,
`package.json`, `public`, `server.js` and 42 `src/lib/*.ts` sources pulled in by
the instrumentation trace (no secrets).
Older release folders keep their copies until cleaned or pruned — §7.

### F4 — WhatsApp numbers disconnected (operations, not code)
Both Evolution instances (the company number and one member's number) are in
state `close` since 2026-12-07 ~18:00 IST. WhatsApp campaign messages so far: 0 sent,
79 failed (67 "Connection Closed"). The CRM already reports "disconnected —
relink". Action: scan the QR again. Note: `autoOutreachEnabled` is ON, so
auto-outreach starts sending as soon as a number reconnects.

### F5 — Rejected WhatsApp webhook calls (info)
35 webhook POSTs got 401 on Dec 5–7: they carried tokens from older instance
configs. Both current instance webhooks carry the right token (compared on
the server, never printed). No action.

### F6 — `/api/autopilot/health` now requires a session (info)
Its only callers are the CRM's own health panel in signed-in browsers
(549 hits), so nothing external breaks.

## 4. Deploy

- Release of 2026-12-09 01:31 IST via the deploy script.
- Tarball **58.1 MB / 2,407 files** (previous releases ~149 MB). Release
  folder 205 MB on disk (previous 388 MB).
- Pre-deploy: no RUNNING/PAUSED campaigns; row counts and settings flags recorded.
- DB backup (mysqldump) before the schema sync, verified (`gzip -t` + table count).
- `prisma db push` without `--accept-data-loss`: in sync in 581 ms.
- PM2 `arceus-crm` online, 0 restarts.
- The deploy's own health probe still called `/api/autopilot/health` without
  credentials and printed a false "check database connectivity" warning (401
  by design since the master audit). The (untracked) deploy script now sends
  the API key read from the server's `.env`; tested on the server: 200 with
  key, 401 without.

## 5. Production verification after deploy

| Check | Result |
|---|---|
| Data | All 23 tables: row counts identical to the pre-deploy baseline |
| Settings flags | `autoOutreachEnabled`, `autoTouchEnabled`, `aiAgentsAutoRun`, `autoReapproachEnabled` unchanged (all ON) — the new OFF defaults only affect new rows |
| Indexes | `ChatMessage_externalId_idx`, `FollowUp_status_dueDate_idx`, `CampaignMessage_campaignId_status_createdAt_idx` present |
| Logs | PM2 error log: only the two expected fail-closed lines from this audit's own Email/Meta webhook probes. Scheduler started |
| Security headers | CSP, HSTS (2 years), X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy present |
| Public files | `/login`, `/robots.txt` (`Disallow: /`), `/manifest.json`, `/offline.html`, `/sw.js` → 200; `/` → 307 `/login` |
| API without session | `/api/contacts`, `/api/settings`, `/api/campaigns` → 401 |
| Webhooks | WhatsApp: no / wrong token → 401. Email, Meta: no secret → 503 (fail closed). Meta verify with wrong token → 403 |
| Sessions (tokens signed on the server, never printed) | forged admin cookie → 401; admin session → 200; **active member** → 200 on `/api/auth`, `/api/followups`, `/`; **unknown member** → 401 + cookie cleared, page → `/login`, `/login` renders; a real **deactivated member** in production → 401 / `/login` (before F2 their cookie kept API access) |
| Leak fix | New release root holds only runtime files (`.next`, `node_modules`, `public`, `prisma`, `scripts`, `server.js`, `package.json`, the lib sources and the env/config files the deploy writes) — no spreadsheets, deploy tooling, logs, docs, tests or local backups |
| Fonts / look | Production `/login` screenshots (1440 px, 390 px) render correctly; no Google Fonts requests; self-hosted `.woff2` served 200 |
| Latency (server-local) | pages 24–37 ms, API 401 path 22–74 ms |

Not exercised on production on purpose: "Run agents now", campaigns and any
send — they would create tasks or message real leads.

Further observations (no change made):
- **Geist never applied (pre-existing):** `<body>` only gets the font
  *variables*, so the app renders in the system font stack — before and after
  the self-hosting change, so the look did not change. The two `.woff2` files
  (~140 KB) download without being used. Apply Geist (a visible change) or
  stop preloading them — owner choice.
- Duplicate security headers: nginx (CloudPanel) and Next both send
  `X-Frame-Options`, `X-Content-Type-Options` and `Referrer-Policy`, the last
  with different values (`strict-origin-when-cross-origin` vs `same-origin`).
  Harmless, but one source should own them.
- A stray release tarball in the releases folder is never pruned (the prune
  only looks at folders) and, like the two older release folders, contains
  the F3 copies.

## 6. Files changed this round

- `src/lib/ai-agents.ts` — F1
- `src/middleware.ts` → `src/proxy.ts` — F2
- `src/lib/maintenance.ts`, `next.config.ts` — F3 (comments/annotations; no logic change in maintenance)
- `.github/workflows/ci.yml` — build step
- `tests/unit/ai-agents-pending.test.ts`, `tests/unit/proxy-session.test.ts`, `tests/integration/member-roles.mjs` — new
- `CONTRIBUTING.md`, `docs/COMPLETE-SYSTEM-GUIDE.md` — point at `src/proxy.ts`

No schema change beyond the 3 additive indexes from the master audit. No data deleted.

## 7. Open items (owner)

1. **Relink both WhatsApp numbers** (F4).
2. **Clean the F3 copies** out of the older release folders and the stray tarball, or let deploy pruning remove the folders (the tarball is never pruned). An older release folder also holds the app's plaintext JSON snapshots from before this deploy.
3. **S11** — callers/REPs can read the whole lead book (unchanged, product decision).
4. Notifications stay workspace-global (unchanged, product decision).
5. Backups: the full nightly backup is CloudPanel's `clpctl db:backup` (daily, 7-day retention) plus the deploy-time mysqldump. The app's own JSON snapshot is partial — `take: 5000` holds about a third of the contacts — plaintext (no backup key set), and written into the release folder, which deploy pruning deletes. Follow-up if wanted: fixed folder + encryption key, or drop it in favour of the CloudPanel dump.
6. Email/Meta webhooks: set `EMAIL_WEBHOOK_SECRET` / `META_APP_SECRET` before turning either on.
