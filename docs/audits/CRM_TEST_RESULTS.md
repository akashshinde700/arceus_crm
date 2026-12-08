# CRM Test Results

All results below were produced by actually running the commands on the developer machine (Windows 11, Node, local MySQL `crm` database) on 2026-12-07. Nothing here was run against production.

| Check | Command | Result |
|-------|---------|--------|
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit -p .` | **0 errors** |
| ESLint | `npx eslint .` | **0 errors, 0 warnings** (Playwright artifacts dir added to ignores; one stale `eslint-disable` removed in `login/page.tsx`) |
| Unit tests | `npm test` (node:test) | **25 / 25 pass** (incl. 7 new tests: admin role resolution, rate limiter) |
| Production build | `npx next build` | **success** |
| E2E full suite | `npx playwright test` (58 tests, Chromium) | **55 passed, 1 failed, 1 flaky, 1 skipped** - see below |
| E2E rerun after fix | `npx playwright test tests/e2e/crm.spec.ts` | **17 passed, 1 skipped** |

## E2E details
- **Failed then fixed:** `crm.spec.ts › Leads › source filter shows friendly labels...` expected the counter text `X of Y leads`. The server-side leads refactor had changed that text. The counter format was restored (`X of Y leads`, with a "newest shown" hint when the list is truncated); the spec then passed.
- **Flaky (passed on retry):** `crm.spec.ts › Leads › add a lead, see it in the list, then delete it` - timed out once on the confirm click, passed on retry and in the rerun.
- **Skipped (data-dependent, by design):** `crm.spec.ts:179` needs scrape history in the local DB; `responsive.spec.ts:169` needs a lead with a phone.
- An earlier full run (before these changes settled) had 2 failures in `responsive.spec.ts` horizontal-scroll tests; the log showed they were caused by a compile error in `CampaignsView.tsx` while it was being edited mid-run. In the clean full run all responsive tests passed.

## Suites covered
`crm.spec.ts` (navigation, leads CRUD, filters, all views render, mobile), `pwa.spec.ts` (manifest, SW, no API caching, offline banner, update flow), `responsive.spec.ts` (viewport matrix 320-2560 px, nav chrome, touch targets), `workflows.spec.ts` (follow-up & deal lifecycles, Contact 360, command palette, honest offline saves, security endpoints).

## Not tested
- Production deployment (not deployed yet).
- Real WhatsApp sending (requires a linked Evolution instance).
- `/api/stats` latency on production data after the rewrite.

## Run: lead types, groups of 400, own-number campaigns (2026-12-07)
All commands run on the developer machine against the local `crm` database (no Evolution API or SMTP configured locally, so no real WhatsApp or email went out).

| Check | Command | Result |
|-------|---------|--------|
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit -p .` | **0 errors** |
| ESLint | `npx eslint .` | **0 errors, 0 warnings** |
| Unit tests | `npm test` | **89 / 89 pass** (new: `lead-category.test.ts`, `lead-groups.test.ts`, NVIDIA `stripReasoning`) |
| E2E new spec | `npx playwright test tests/e2e/lead-groups.spec.ts` | **7 / 7 pass** |
| E2E full suite | `npx playwright test` (73 tests) | **72 passed, 1 skipped, 0 failed, 0 flaky** |
| Production build | `npx next build` | **success** |

- New E2E coverage: every lead in exactly one group of <= 400 and counts equal the leads API (all leads, one owner, status filter); lead-type summary adds up to the total; type create / change / Lost blocks / another type re-approaches / form status wins / bad value 400 / bulk / filter / follow-ups filter; a group campaign stores its group + label and appears in that group's history (Email channel, cancelled and deleted right after); unknown group reaches nobody (400); Campaigns page shows Whose leads, lead types, groups, sender card, By group tab; Leads page chips are the 10 lead types (no Warm).
- Skipped (data-dependent, by design): `crm.spec.ts:162` (Team Lead Scraper history) needs scrape history in the local DB - confirmed by re-running it alone.
- Not tested: production data volumes (15k+ leads -> about 39 groups), real WhatsApp sending from a member's own number, the "queued behind another campaign on the same number" flow with live sends.
