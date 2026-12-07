# Arceus CRM - Audit Report

Stack: Next.js 16 (App Router, standalone), Prisma 6 + MySQL, Zustand, shadcn/ui, Evolution API (WhatsApp), PM2 on VPS.
Production size at audit time: 15,491 contacts (13,601 WhatsApp-eligible, 1,321 email-eligible), 11 team members (10 CALLER, 1 MANAGER).

## Summary
| Area | Result |
|------|--------|
| Security | 2 critical (privilege escalation via team PATCH, password hashes in API output), 4 high, 2 medium - all fixed in code. 1 owner action open (`.dbg.py` with server password). See CRM_SECURITY_AUDIT.md. |
| Functional | WhatsApp disconnected-number sends, broken inbound webhook token, search/bulk limited to newest 500 leads, stale search results - fixed. See CRM_BUGS_AND_FIXES.md. |
| Performance | Dashboard stats loaded whole tables (~0.96 s in prod) - moved to SQL aggregates. Team list counts in SQL. |
| PWA | Customer data cached in Cache Storage and kept after logout - removed; honest offline mode. See CRM_PWA_AUDIT.md. |
| UI/UX | Bulk audience modes, per-member WhatsApp, role-aware navigation, server-backed lead search. See CRM_UI_UX_IMPROVEMENTS.md. |
| Tests | Unit 25/25; E2E results in CRM_TEST_RESULTS.md. |

## Module review
| Module | Reviewed | Notes |
|--------|----------|-------|
| Auth / session / middleware | yes | Rate limiting added; secure cookie; owner/API-secret paths unchanged. |
| Team & roles | yes | ADMIN + MANAGER = admin. Self-edit limited for others. |
| Leads (contacts) | yes | Server filters; ownership changes admin-only. |
| Deals / pipeline | yes | No bugs found; includes now safe via global `passwordHash` omit. |
| Follow-ups | yes | No bugs found; E2E lifecycle passes. |
| Dashboard / stats | yes | Rewritten for performance. |
| WhatsApp (send, inbound, per-member numbers) | yes | See B1, B2; sender routing via `pickSender`. |
| Campaigns / bulk | yes | 500-recipient cap, 12-120 s randomized delay kept. |
| Automations / autopilot / AI tools | yes | Admin-only triggers. |
| Imports (CSV / IndiaMART / Meta) | yes | Admin-only for external sources; owner forced for non-admins. |
| Service worker / PWA | yes | v5. |
| Accessibility | partial | Not audited end-to-end. |

## Constraints respected
No rebuild, no feature removed, no records deleted, schema changes additive and nullable, auth never disabled for tests, no secrets added to code.

## Open decisions for the owner
1. Should callers see all leads or only leads assigned to them? (Currently: all.)
2. Delete `.dbg.py` and rotate the server password.
3. Deploy this branch (production still runs the previous build).
