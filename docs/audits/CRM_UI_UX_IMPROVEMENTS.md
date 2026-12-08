# CRM UI/UX Improvements

## Done (in code, type-checked, covered by existing E2E where noted)
| Area | Change |
|------|--------|
| Leads list | Search/filters now run on the server, so they reach all 15k+ leads (was: only the newest 500). Shows "Showing newest X of Y leads - search or filter to narrow". Status counts come from the server. |
| Bulk send | Audience modes **All / Filter / Selected contacts** in WhatsApp Center and Campaigns; live recipient count from server; contact picker with server search and "Select all matching" (max 500). "Bulk send" button on selected leads in Leads view. |
| WhatsApp | Link status + relink (QR / pairing code) panel in Settings; per-member "My WhatsApp" in the user menu; admin overview of every member's number; clear "number disconnected - relink" error instead of silent failure. |
| Role-aware UI | Admin-only views (AI Hunter, AI Team, Clients, Settings) hidden from nav for callers and show an "admins only" message if opened directly. Assign/split/forward/scrape/delete controls hidden for non-admins (server enforces the same). |
| Offline | Dedicated offline page with retry; banner text no longer promises saves that never happen. |
| Data freshness | `useApi` ignores out-of-order responses, so fast typing in search cannot show results for an older query. |
| Dashboard | Same data, served from SQL aggregates (faster load). Weekly "activities" series now counts all activities, not only the last 15. |

## Not done / recommended next
- [ ] Full accessibility pass (screen reader labels on every icon button, focus order in dialogs) - partially present, not audited end-to-end.
- [ ] Pagination ("load more") for the leads table beyond the newest 1000 rows; today users narrow with search/filters.
- [ ] Horizontal-overflow check is covered by `responsive.spec.ts`; no visual redesign was attempted (rule: do not rebuild).

## Lead types and caller scope (follow-up request)
| Area | Change |
|------|--------|
| Lead colours | Every lead shows a type badge + coloured stripe: **Hot** (orange - qualified or score 70+), **Warm** (amber - contacted), **Cold** (blue - new), **Customer** (green), **Not interested** (red - LOST or do-not-contact; row tinted red). Rule lives in `src/lib/lead-temp.ts`, shared by UI and API. |
| Lead type chips | Clickable chips with live counts in Leads view and in the bulk contact picker (`/api/contacts?temp=HOT`, `summary=1` returns `byTemp`). |
| Callers | Leads view opens on **My leads** for non-admins; bulk picker / counts only list their own leads; `POST /api/campaigns` only accepts a caller's own leads (server-enforced). |
| Not interested | WhatsApp blocked on the server (`POST /api/whatsapp` returns 403, also when the number is typed by hand); red banner and disabled WhatsApp buttons in the lead drawer, lead menu and compose box. Bulk/campaign/automation already excluded them. |

## Lead types, groups of 400 and bulk WhatsApp (Dec 2026)
| Area | Change |
|------|--------|
| Lead types | Hot / Warm / Cold chips and badges replaced by the team's 10 lead types (Fresh AI ... Long term planning) + "Not set": chips with counts on Leads and Follow-ups, badge + coloured stripe on every lead (Lost rows stay red). Set from the lead form, lead drawer, row menu or bulk bar. "Sort: Hot first" is now "Sort: Priority first" (same order). |
| Bulk WhatsApp (WhatsApp Center) | 4-step wizard like TeleCRM's broadcast: 1. Number (your own WhatsApp, QR link right there if it is not linked), 2. Leads ("Whose leads" dropdown for admins with All leads / My leads / each person / Unassigned and counts, lead-type chips, group list, live "Select N leads"), 3. Message (templates, variables, media), 4. Confirm (from, to, group history, pace). |
| Campaigns page | Same "Whose leads", lead types and group list in All / Filter modes; "Sends from" card for WhatsApp; >500 message points to a group; "By group" tab shows every group's campaigns with a Use button; history rows show group label, who started it, sending number, and "Queued - starts after X". |
| Groups | Every group shows leads/400, free room ("new leads join here"), ready count, last campaign (when, by whom, sent/total) or "Never sent", leads that missed the last campaign, and a "Next" badge. Picking happens automatically when the audience is over 500. |


## Simpler daily flow: simple dashboard, Mine/Everyone follow-ups, in-app guide (Dec 2026)
Pain points addressed: "CRM samajh nahi aata", "dashboard pe bahut zyada dikh raha hai", "me and my team maintain follow-ups separately".

| Area | Change |
|------|--------|
| Dashboard Simple view (default) | Dashboard now opens on a **Simple view**: 4 quick-action tiles (Follow-ups / Leads / Inbox / WhatsApp), only 3 key numbers (Total Leads, Open Pipeline, Won Revenue) and a **Today's focus** list with one-tick complete buttons. One button switches to the **Full dashboard** (charts, pipeline, sources, activity, top deals) and the choice is remembered per browser (`arceus.dashboard.mode`). |
| Follow-ups Mine / Everyone | Follow-ups page has an explicit **Mine / Everyone** switch at the top. "Mine" = follow-ups assigned to you (the daily work list, the default for everyone); "Everyone" = the whole team's list, with a per-member filter for admins. The choice is remembered per browser (`arceus.followups.scope`). Bucket counts always match the chosen scope, so "my overdue" and "team overdue" never get mixed up. |
| How-to-use guide | A short **4-step guide** (Leads -> Follow-ups -> Inbox/WhatsApp/Email -> Dashboard) opens once on first visit and can be reopened any time with the **?** button in the top bar. It includes the "one team, one place" rule: log every follow-up inside the CRM, not in personal WhatsApp chats or notebooks, so everyone sees the same list. |
| Single source of truth | With Mine/Everyone + the guide, callers know exactly which list is theirs and admins can review the whole team - one shared follow-up record instead of separate personal notes. |

Verification: `tsc --noEmit` clean, eslint clean on changed files, 89/89 unit tests pass, `next build` succeeds. Production note: the team currently works in TeleCRM (SaaS) in parallel - to finish unifying data, pick ONE system for follow-ups (this CRM) and update the guide habit accordingly.
