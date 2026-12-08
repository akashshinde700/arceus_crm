# CRM Audit Progress

Legend: [x] done and verified, [ ] not done.

## Discovery
- [x] Map stack, routes, schema, deployment
- [x] Measure production data size and `/api/stats` latency (~0.96 s)

## Security
- [x] Team PATCH privilege escalation fixed
- [x] passwordHash removed from all API output (global Prisma omit)
- [x] Admin-only checks on ~50 routes (ADMIN + MANAGER)
- [x] automations/run GET no longer executes unauthenticated
- [x] Login / API-secret / password-change rate limiting
- [x] Secure cookie for API-secret session
- [ ] Delete `.dbg.py` and rotate server password (owner action)
- [ ] Decide caller data scope: all leads vs own leads (owner decision)

## Functional
- [x] WhatsApp disconnected-number guard + relink UI
- [x] Inbound webhook token fix
- [x] Per-member WhatsApp numbers
- [x] Server-side lead search/filters across all 15k+ leads
- [x] Bulk audience: All / Filter / Selected, 500 cap, 12-120 s delay
- [x] Stale-response guard in `useApi`

## Performance
- [x] `/api/stats` on SQL aggregates
- [x] `/api/team` counts in SQL
- [ ] Measure `/api/stats` latency in production after deploy

## PWA
- [x] No API / uploads caching; offline 503 JSON
- [x] Offline page, honest offline banner
- [x] Cache cleared on logout
- [ ] Lighthouse audit

## UI/UX
- [x] Role-aware navigation and controls
- [x] Leads counter "X of Y leads" with truncation hint
- [ ] Full accessibility audit
- [ ] Leads pagination beyond 1000 rows

## Verification
- [x] tsc clean
- [x] ESLint clean
- [x] Unit tests 25/25
- [x] E2E full run + targeted rerun (see CRM_TEST_RESULTS.md)
- [x] `next build` succeeds
- [ ] Deployed to production (awaiting owner approval)

## Documentation
- [x] CRM_AUDIT_REPORT.md
- [x] CRM_AUDIT_PROGRESS.md
- [x] CRM_BUGS_AND_FIXES.md
- [x] CRM_UI_UX_IMPROVEMENTS.md
- [x] CRM_PWA_AUDIT.md
- [x] CRM_SECURITY_AUDIT.md
- [x] CRM_TEST_RESULTS.md
- [x] CRM_FINAL_REPORT.md
