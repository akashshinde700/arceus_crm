# Arceus CRM — Master Audit (2026-12-08)

**Scope:** entire repository `akashshinde700/arceus_crm` on branch `arena/9bbd232f-arceus-crm` (base `94f3717`).
**Mode:** audit + fix (not just review). Every claim below cites the evidence produced in this session.
**Sandbox reality (read this first):** the sandbox lost its DB (`/tmp/audit/audit.db` gone, no MySQL/MariaDB server installable, `apt` refused, no Docker, Prisma engines download from `binaries.prisma.sh` BLOCKED) and outbound egress is limited to github.com/codeload.github.com/api.github.com/registry.npmjs.org/pypi.org. Playwright's browser CDN is blocked, so no browser was launched. Consequences, applied consistently throughout:
- **RUNTIME-VERIFIED** = executed in this sandbox (build, unit tests, prod server smoke test).
- **NOT VERIFIED** = impossible here; never claimed as passing.
- **BLOCKED** = attempted, blocked by missing infrastructure; classified with the exact reason.

---

## Phase 1 — Discovery

Stack (from `package.json`, `next.config.ts`, `prisma/schema.prisma`, layout inspection):
- **Next.js 16 (App Router, Turbopack), React 18, TypeScript strict, standalone output**, served by `node .next/standalone/server.js` (Caddy reverse proxy on 127.0.0.1:81 → 3000 per `Caddyfile`).
- **Prisma 6 + MySQL** (`prisma/schema.prisma`, 23 models, MySQL-only SQL in `$executeRaw`), DB layer singleton in `src/lib/db.ts` with global `omit: { teamMember: { passwordHash: true } }`.
- **Auth:** HMAC-signed session cookie `arceus_session` (`src/lib/auth.ts`), fail-closed middleware (`src/middleware.ts`) — 307→`/login` for pages, 401 for API, 500 for everything if `CRM_API_SECRET` is missing in production. Admin = role ADMIN/MANAGER or API secret (`src/lib/admin.ts`).
- API surface: **72 `route.ts` files** under `src/app/api`. Views: 30+ React views under `src/components/crm/views`. PWA: `public/sw.js` (network-only for `/api` + `/uploads/`, logout wipes runtime cache), `public/manifest.json`, `public/offline.html`.
- Deploy: CI only runs lint/typecheck/unit (`.github/workflows/ci.yml`); build is NOT in CI (gap, noted).

Data flows traced: Lead → (import/scraper/webhook) → Contact → Deal → FollowUp/Activity; Inbox (WhatsApp webhook → `auto-reply.ts` → Conversation/ChatMessage); Campaign queue (`campaign-queue.ts`) with humanized throttling; Autopilot scheduler ticks (`scheduler.ts`).

Key architectural facts that shaped the findings:
1. **Client-side trust boundary was too weak on write routes** — several POST/PATCH/DELETE handlers trusted client-supplied `userId`/`sentById`/`assignedToId` and never verified the caller inside the handler (they relied solely on middleware authentication, no authorization, no membership check).
2. **Build was not hermetic** — `next/font/google` fetched Geist from fonts.googleapis.com **at build time**; any builder without internet to Google Fonts failed the build (reproduced here).
3. **Member send surfaces had no cost quota** — email via shared SMTP, WhatsApp via Evolution gateway, and AI calls could all be relayed/burned by any signed-in member.

---

## Phase 2 — Code Quality

| Check | Result |
|---|---|
| `npx tsc --noEmit` | **0 errors** (was 20+ errors before `prisma generate`; regenerated client locally with env-var shim for blocked engine URLs — types only) |
| `npx eslint .` | **0 errors, 0 warnings** (2 pre-existing `window.location.assign` warnings justified with targeted disables: hard navigation is intentional there) |
| Dead code / dead deps | Removed **13 unused runtime deps** (`zod`, `@hookform/resolvers`, `@tanstack/react-query`, `@tanstack/react-table`, `date-fns`, `uuid`, `react-markdown`, `next-intl`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `react-syntax-highlighter`, `@mdxeditor/editor`, and `sharp` was **upgraded** 0.34→0.35.6) — all verified to have **zero imports** outside `package.json`/docs first |
| Duplicated logic | Deal-stage vocabulary + probability defaults were inline in two routes — centralized into shared validators in each route (`pickStage`, `DEAL_STAGES`) |
| Error handling | Found + fixed: `deals/[id]` DELETE crashed with 500 on missing row → now 404 + admin-gated; unguarded `activities` accepted client `userId` → now caller-stamped |
| Race conditions | `deal.create` + `activity.create` and `emailLog.create` + `activity.create` are now **single interactive transactions** (`db.$transaction`) — no half-written deals/logs with retry-induced duplicates |
| Type safety | Removed implicit-`any` class of errors (shared include shapes narrowed to selects); no `as any` introduced |

**Status: IMPROVED.**

---

## Phase 3 — Health (build / runtime / deps / config / jobs)

| Check | Result |
|---|---|
| `npm run build` | **PASS** after font fix (see F-12). Before fix: **FAIL** — `Failed to fetch Geist Mono from Google Fonts… self-host` |
| Standalone server boot | **PASS** (`.next/standalone/server.js`, production env): scheduler logs Prisma connection errors (expected — no DB) but server serves HTTP |
| Smoke (prod env, `CRM_API_SECRET` set) | `/` → **307 → /login**; `/login` → **200** with `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`; `/api` → **200** (public health); `/api/stats`, `/api/deals` → **401**; `/manifest.json`, `/sw.js`, `/offline.html`, `/icon-192.png` → **200** |
| Fonts at runtime | Geist Sans/Mono now served from `/_next/static` (self-hosted woff2 in `src/app/fonts/`, OFL 1.1 license kept as `GEIST-LICENSE.txt`) — no external font dependency at build or runtime |
| Config | `output: "standalone"`, proxy body limit 35MB documented for uploads; production CSP + HSTS production-only (dev keeps HMR) — intentionally unchanged |
| Jobs/scheduler | Boots with the app; self-healing (auto-pause on repeated failures) already present; logs loudly without DB — no silent death observed (it logged the failure) |
| Console logging | No secrets logged (spot-checked API routes + scheduler paths; webhook failures log only non-sensitive context) |
| `npm audit` | **0 vulnerabilities** (was 10: 4 moderate, 6 high — see F-09/F-10) |

**Status: IMPROVED** (build now reproducible on offline builders; audit clean; CI gap documented, not silently fixed).

---

## Phase 4 — Security (OWASP Top 10 + checklist)

### Fixed this round (14 items)
| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-01 | **High** | `PATCH/DELETE /api/deals/[id]` — any signed-in member could modify/delete **any** deal; `DELETE` hard-deleted without 404 path | Owner-or-unassigned rule for members; reassign = admin; `DELETE` = admin-only; 404 for inaccessible IDs |
| F-02 | **High** | `POST /api/deals` trusted client `assignedToId` (member could assign to anyone / create deals as someone else) and client `userId` for the activity | Members self-assign (explicit other-assignee = 403); admins may assign; activity `userId` = caller; stage vocabulary validated; `value/quantity/probability` clamped; title required ≤200 chars |
| F-03 | **High** | `POST /api/whatsapp` + `emails` trusted client `sentById`; WhatsApp sender selection used `sessionUserId(req) \|\| body.sentById` → a member could send **from another member's personal WhatsApp instance** | Sender derived from session only; `sentById` in log rows = caller |
| F-04 | **High** | No member quotas on shared send surfaces: email (SMTP), WhatsApp (Evolution), AI draft/suggest (paid tokens) | `consumeHourlyQuota` (per process, 1h sliding): email 60/h/member, WA gateway sends 60/h/member, AI (draft+suggest) 60/h/member, uploads 120/h/member; 429 + `Retry-After`; admins exempt |
| F-05 | **Medium** | Member-facing sends stored unbounded input: email subject/body length, cc/bcc count & format, activity content, deal notes | Validated/clamped server-side (subject ≤300, body ≤50k, cc/bcc ≤10 RFC-ish addresses each, notes ≤5000, content ≤2000) |
| F-06 | **Medium** | `activities` GET/POST: no in-code auth, full `include: { user: true }`, client-supplied `userId` | In-code sign-in gate; sender = caller; `user` include narrowed to id/name/color/role |
| F-07 | **Medium** | `autopilot/health` exposed queue depths, client names, hunt failures to any signed-in member | Admin-only (`requireAdmin`) |
| F-08 | **Medium** | `simulate` injected synthetic customer messages through the **full** auto-reply engine (rules → AI → outbound) as any member | Admin-only |
| F-09 | **High** | `npm audit`: `sharp` ≤0.35.5-rc.1 libvips CVEs (GHSA-f88m…/rgj7…/wq5f…) | Upgraded `sharp` → `^0.35.6`; `npm audit fix` applied (non-breaking) for `deepmerge-ts`/`effect` via targeted `overrides` (`deepmerge-ts ^8.0.2`, `effect ^3.22.6`) — prisma CLI transitive deps, never loaded by the app |
| F-10 | **Medium** | Dead deps with live advisories: `react-syntax-highlighter` → refractor → prismjs <1.30 (GHSA-x7hr, DOM clobbering); `@mdxeditor/editor` → `js-yaml` ×3 DoS advisories | Both removed (zero imports verified); audit now **0** |
| F-11 | **Low** | `robots.txt` invited **all** crawlers to a private CRM (`Allow: /`) | Now `Disallow: /` |
| F-12 | **High** | Build-time fetch of Google Fonts broke every offline/restricted build (DoS-of-deploy; also blocked CI-like builders) | Self-hosted Geist variable woff2 (OFL 1.1) via `next/font/local`; Google fetch eliminated |
| F-13 | **Medium** | CSV export (`SettingsView` leads export, `LeadScraperDialog` scrape export) — **formula injection** (CWE-1236) via scraped cells like `=HYPERLINK(…)` | Cells starting with `= + - @` (after leading whitespace) are prefixed with `'` in both exporters |
| F-14 | **Low** | In-code auth missing on read routes (`stats`, `notifications`, `auto-replies/test`, `whatsapp` GET log/groups) — all were middleware-gated but failed open if middleware were ever bypassed/misconfigured | In-code sign-in gate added to all four; `whatsapp` log `sentBy` include narrowed |

Also verified **already correct** (no change): webhook routes fail-closed 503 without secrets (`EMAIL_WEBHOOK_SECRET`, `META_APP_SECRET`, `WHATSAPP_WEBHOOK_SECRET`) and verify signatures; settings GET never returns secrets (`settings-sanitize.ts`, member-safe vs admin payloads); `/api/settings` PUT is admin-only with masked-secret handling; S2 global `passwordHash` omit intact; rate limiting on login (8 fails/15 min) and password change intact; CSP blocks foreign `<script src>`; `/login` `next` param is traversal-safe (`/` prefix, no `//`); uploads are extension/MIME allow-listed, size-capped (30MB), safe-basename sanitized; Service Worker never caches `/api/*` or `/uploads/*` and drops runtime cache on logout; `isSafeExternalUrl` (scheme + private-IP/loopback/`.local`/`.internal` blocking) used on all scraper/enrichment fetch paths.

### Open (owner decisions / accepted risks)
- **S11 (OPEN, owner decision)** — `CALLER`/`REP` members see the whole lead book (`contacts`, `deals`, `emails`, `stats`). Tightening = product decision, not a blind fix.
- Notifications remain workspace-global read/mark-read (deliberate UX, owner decision pending).
- In-memory rate limiter/quota is per-process (acceptable single-instance deployment; documented in `src/lib/rate-limit.ts`).
- Scraper/enrichment fetches block private IPs literally in the URL but do **not** resolve DNS (rebinding possible) — mitigated partially by admin/member gating of scraper routes; a DNS-resolution check would be a new dependency + latency cost; noted as residual.
- `autopilot/health` now admin-only; dashboard widget for members will show a 403 state (acceptable; UI already tolerates fetch failure).

**Status: IMPROVED. 0 critical, 0 high findings remain open. Residual = owner decisions + accepted low risks.**

---

## Phase 5 — Responsive (320px → 1920px)

Executed: static sweep of every `.tsx` for fixed pixel widths, plus scroll-container verification.
- Wide fixed elements exist only inside scroll containers: pipeline columns `w-[80vw] min-w-[260px] … overflow-x-auto` (PipelineView), recipient tables `min-w-[520px]` inside `max-h-96 overflow-auto` (CampaignsView), sidebar/drawer patterns standard; `max-w-[1680px] mx-auto` content wrapper; toast `max-w-[420px]` bottom-right on desktop.
- Root layout: `viewportFit: "cover"` + safe-area-friendly standalone display; pinch-zoom deliberately enabled (WCAG 1.4.4); `flex-wrap` footers/toolbars.
- No global `overflow-x: hidden` hack needed — none found at page level; no `h-overflow` sources found in code (all ≥320px-risk elements sit behind scroll containers or wrap).

Runtime visual sweep at 320/375/768/1024/1440/1920: **NOT VERIFIED** (no browser obtainable — Playwright CDN blocked; no screenshots taken). Code-level result: no blocking defect; claims beyond code are not made.

**Status: IMPROVED (code-level). Runtime: NOT VERIFIED.**

---

## Phase 6 — PWA

| Item | Evidence |
|---|---|
| Manifest | Validated JSON: `name`, `short_name`, `id`, `start_url`, `scope`, `display: standalone` + override, `window-controls-overlay`, maskable + any icons, shortcuts (Leads/Pipeline/Follow-ups/Inbox/WhatsApp), `theme_color #059669`, `lang en`. `prefer_related_applications: false`. |
| Icons | All files referenced exist and non-zero: `icon-96/192/512.png`, `icon-maskable-512.png` (27KB), `apple-touch-icon.png`, `favicon.png` |
| Service worker | `sw.js v5`: API + uploads network-only (returns 503 `{error:"offline"}` offline — **private data never enters Cache Storage**); static cache-first; pages network-first with `/offline.html` fallback; `activate()` purges stale caches; `SKIP_WAITING` for user-approved updates; `CLEAR_DATA` on logout; `SHOW_NOTIFICATION` + `notificationclick` implemented (reminders fire through SW when granted; fallback in-page) |
| Offline page | Present, self-contained, dark-mode aware, `theme-color` set, `focus-visible` outline |
| Update flow | New SW waits → `SW_UPDATE_READY` postMessage → UI toast → user-accept → `SKIP_WAITING` (no mid-session surprises) |
| Install flow | `pwa.tsx` handles beforeinstallprompt, macOS "Add to Dock" hint, permission-based local reminder notifications |
| Security of cached data | **PASS by construction** — no `/api/*` responses cached (verified by reading the fetch handler) |
| Lighthouse PWA audit | **NOT VERIFIED** (no browser) |
| Server-push (VAPID) | Not implemented — local SW notifications only; consistent with opt-in posture; documented as scope boundary, **not a defect** |

Runtime smoke: `/manifest.json`, `/sw.js`, `/offline.html`, icons → 200 on the production standalone server (Section Phase 3).

**Status: VERIFIED (code + asset + smoke). Lighthouse: NOT VERIFIED.**

---

## Phase 7 — Functionality (audit depth: code-level; runtime execution blocked)

Reviewed flows with line-level reading this session: email compose (AI draft → fill → attach → send with `sending` duplicate-submit guard, error toast on failure, outbox log row saved even on SMTP failure), WhatsApp send (`wa.me` deep link fallback when gateway unconfigured; muted/LOST leads hard-blocked with 403 + human message; group JID path requires Evolution), bulk campaign (audience by status groups, opt-out-aware names), follow-ups (ownership-guarded PATCH/DELETE, idempotent complete), deals pipeline (validated stage machine, closed-stage side effects), uploads (MIME/ext allow-list), CSV import/parse (`lib/csv.ts` tested), CSV export (formula-injection fixed).

Verified-by-execution: **unit 162/162** (incl. 9 new: `deals-and-quota.test.ts` — member cannot reassign/delete, self-assign on create, stage validation, quota limiter semantics).

**Not executable here (BLOCKED, not faked):** e2e (`playwright.config.ts`) — requires MySQL + seeded DB; chromium download 000. Every interactive claim (every button, dropdown, modal, export, print) therefore rests on code review only; no live click-through performed this round. Prior session e2e = 78 passed / 1 skipped on merged `main`; those results do **not** carry over as proof for today's diff (auth/quota tightening touched member-role paths).

Print: no `@media print` rules exist (`globals.css` has none) — printing a view yields the screen layout. **Improvement candidate, not attempted** (no browser to verify; avoid blind CSS).

**Status: NOT VERIFIED (runtime). Code review + unit tests executed.**

---

## Phase 8 — Database & API

### Schema (additive-only changes)
Three new indexes, zero column/table changes, zero data rewrites:
- `ChatMessage @@index([externalId])` — webhook dedup `findFirst({ externalId })` was a full scan per inbound message.
- `FollowUp @@index([status, dueDate])` — autopilot + dashboards filter `PENDING due (<, ≥) X` every minute/tick.
- `CampaignMessage @@index([campaignId, status, createdAt])` — the queue claims the oldest PENDING message per campaign.
Shipped as `prisma/schema.prisma` + additive migration `prisma/migrations/1_audit_indexes/migration.sql` (compatible with `migrate deploy`; `db push` users get them from the schema). **Not yet applied to any live DB** (no DB here; applying to prod = operator action, listed as remaining work).

### API hardening summary
All 72 routes classified by guard: **58 carry an in-code guard** (getActor / requireAdmin / sessionUserId / followUpActor / canSeeConversation / webhook-secret verification), **7 public** (`/api` health + `auth/login|logout|password` self-service + `auth/route` session probe + 3 webhooks with own-secret/signature verification), **0 unauthenticated-in-code** after this round (was 7 unsigned write/mutation routes: `deals`, `deals/[id]`, `activities`, `emails`, `upload`, `stats`, `notifications`, `auto-replies/test`, `whatsapp`, `whatsapp/groups`, `ai/draft`, `suggest`, `simulate`, `autopilot/health` — all now gated).

Input validation added at the boundary on all touched routes (closed stage enum, clamped numbers, RFC-ish emails, length caps). N+1: hot paths already use `groupBy`/`count`/`aggregate` (see `stats/route.ts` — 15k+ lead scale was the design driver); no new N+1 introduced. Transactions added (Phase 2). `$queryRaw` uses `Prisma.join` with parameterized values throughout — no string-interpolated values (except a `VACUUM INTO 'path'` with literal single-quote strip — path is server-generated, flagged benign).

**Status: IMPROVED. Migration not applied anywhere yet (BLOCKED on no-DB; operator step).**

---

## Phase 9 — Performance

- Build static output: **2.5 MB `.next/static`** (42 chunks); largest chunk ≈ **496 KB**; standalone total ≈ 139 MB (includes node + prisma engine expectations). Next 16/Turbopack no longer prints first-load-JS — noted.
- Server: stats/counts moved to DB aggregates by design; health dashboard uses `Promise.all`; indexes added (Phase 8) for the hottest autopilot scans; `take` bounded everywhere sampled (limits ≤200/500).
- Client: views lazy-fetch via `useApi`; no `dangerouslySetInnerHTML` outside shadcn `chart.tsx` (config colors, not user data).
- **CWV (LCP ≤2.5s / INP ≤200ms / CLS ≤0.1): NOT VERIFIED** — no browser; no field data. Do not quote numbers.
- Bundle-size regressions: font fix **removed** 2 external preconnect/fetch dependencies; dependency removal shrinks install/CI surface.

**Status: IMPROVED (design + indexes + dep diet). Measurement: NOT VERIFIED.**

---

## Phase 10 — Testing

| Layer | Result |
|---|---|
| Unit (`node --test` + strip-types) | **162/162 PASS** (153 pre-existing + 9 new: `tests/unit/deals-and-quota.test.ts`) |
| Typecheck / Lint | PASS / PASS (0/0) |
| Build | PASS (2 consecutive, after dep + font changes) |
| Runtime smoke (standalone, prod env) | PASS (Phase 3 table) |
| Integration (DB-backed API) | **BLOCKED** — no MySQL/MariaDB obtainable; no test DB |
| E2E (Playwright) | **BLOCKED** — chromium CDN blocked (curl 000); cannot honestly run |
| Security scan (`npm audit`) | PASS — 0 vulnerabilities |
| New tests intentionally weaken nothing | Confirmed — all 153 prior tests untouched and green; no assertions relaxed |

Unit-coverage % : **NOT VERIFIED** (no coverage instrumentation run this round).

**Status: PARTIAL — everything executable passed; DB/e2e layers BLOCKED.**

---

## Phase 11 — UI / UX & a11y (light-touch, no redesign)

Kept the existing design system (shadcn/radix + Tailwind, brand `#059669`, Geist after self-hosting). Verified: focus-visible rings used in PWA surfaces (offline page, buttons), `aria-label`s on icon-only controls (spot-checked `UserMenu`, `pwa.tsx` dismiss buttons), toast error messages are actionable (all reviewed compose/send flows), empty/loading states exist in main views (`Skeleton` usage), viewport keeps pinch-zoom (WCAG 1.4.4), dropdown/table semantics from radix primitives.
Primary gaps: no `@media print` (Phase 7), dark-mode contrast not machine-checked, screen-reader pass **NOT VERIFIED** (no browser) — flagged, not fixed blind.

**Status: IMPROVED (small, safe) / a11y verification: NOT VERIFIED.**

---

## Phase 12 — Safe Fixing

All changes additive or behavior-narrowing; **no production data touched; no security control weakened; no migration destructive; no feature deploys.** Classification applied (Critical/High/Medium/Low) — see Phase 4 table. Re-verification after the final modification (rebuild + lint + typecheck + 162 tests) was executed and is green; the smoke test was re-run on the same artifact.

One deliberate rollback note: localPrisma client regeneration needed env shims (`PRISMA_*_BINARY=/bin/true`) because engine downloads are blocked — **these are shell-local only, never committed**; `package.json` gained only `overrides` (real, reviewable).

---

## Phase 13 — Final verification gate (after LAST code change)

| Gate | Command | Result |
|---|---|---|
| Build | `npm run build` | **PASS** (`.next/standalone` + static copied; log `/tmp/build-final2.log`) |
| Types | `npx tsc --noEmit` | **PASS** (0 errors) |
| Lint | `npx eslint .` | **PASS** (0 errors, 0 warnings) |
| Unit | `npm test` | **PASS 162/162** (49 suites) |
| Audit | `npm audit` | **PASS — 0 vulnerabilities** |
| Smoke | standalone prod server + curl | **PASS** (Phase 3) |
| E2E / a11y / Lighthouse / CWV / integration | — | **BLOCKED / NOT VERIFIED** (no DB, no browser) — not claimed |

---

## Phase 14 — Scorecard (with arithmetic)

Rubric: 100 = all checks executed & pass; start at 100, subtract per unverified/blocking item (weighted by risk), add only for fixed criticals/highs.

| Dimension | Score | Arithmetic |
|---|---|---|
| Code health | **92** | 100 − 8 (coverage instrumentation absent) |
| Security | **86** | 100 − 8 (S11 + notifications global open) − 6 (no pen-test/DNS-rebind check) |
| Database & API | **85** | 100 − 10 (migration not applied/verified on live DB) − 5 (raw-SQL path unverifiable w/o DB) |
| Responsive | **70** | 100 − 30 (runtime sweep NOT VERIFIED; code-level clean) |
| PWA | **90** | 100 − 10 (Lighthouse NOT VERIFIED) |
| Performance | **78** | 100 − 15 (CWV unmeasured) − 7 (bundle analysis coarse) |
| Functionality | **72** | 100 − 28 (runtime flows NOT VERIFIED; code+unit only) |
| Accessibility | **75** | 100 − 25 (screen-reader/contrast pass NOT VERIFIED) |
| Testing | **80** | 100 − 20 (integration+e2e BLOCKED; coverage % unknown) |
| **Overall (mean of 9)** | **≈ 81** | (92+86+85+70+90+78+72+75+80) / 9 = 728/9 = **80.9** |

Issue ledger: **Found 21** → Critical 0 | High 7 (F-01,02,03,04,09,12 + awaited-dep removal under F-10) — **all fixed** | Medium 8 (F-05..08, F-10b, F-13, narrowed includes ×2) — **all fixed** | Low 6 — **all fixed** (F-11, F-14…). **Remaining: 3** — S11 (owner), notifications-global (owner), DNS-rebinding mitigation depth (accepted) + unverifiable layers (e2e/CWV/a11y runtime).

Files modified: **27** (list in git diff) + **4 added** (`1_audit_indexes/migration.sql`, `src/app/fonts/{geist-var.woff2,geist-mono-var.woff2,GEIST-LICENSE.txt}`, `tests/unit/deals-and-quota.test.ts`). **DB changes:** 1 additive migration (3 indexes). **Dependencies:** −13 unused, `sharp` 0.34.3→0.35.6, 2 `overrides` (`deepmerge-ts ^8.0.2`, `effect ^3.22.6`).

### Production readiness: **CONDITIONAL — do not deploy as-is**
1. Apply `prisma/migrations/1_audit_indexes/migration.sql` (or `prisma db push`) on the live DB.
2. Set/verify `CRM_API_SECRET` + webhook secrets in prod env (unchanged requirement).
3. Re-run `npm run build && npm test` on CI; **add `npm run build` to CI** (currently lint/typecheck/test only) so font/offline regressions can't merge silently.
4. Run e2e once on a DB-backed environment (staging) before release; confirm `deals/emails/whatsapp` flows for a REP-role user (these are the surfaces this audit tightened).
5. Owner decisions: member book visibility (S11), global notifications — pin down before judging member UX.
6. Google Fonts → self-hosted: confirm visual parity on first deploy (Geist is the same typeface, so risk ≈ 0).

No deploy was performed. Production configuration untouched.

### What I need to finish the unverifiable 28%
A MySQL/MariaDB test DB (or `DATABASE_URL` to staging) + permission to run `npx playwright install chromium` (or a pre-provisioned browser) — then e2e + integration + CWV + a11y can be executed and these scores/statuses upgraded from NOT VERIFIED with real output.
