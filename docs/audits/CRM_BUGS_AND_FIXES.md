# CRM Bugs and Fixes

Security items are detailed in CRM_SECURITY_AUDIT.md (S1-S11). This file lists functional and performance bugs plus the full set of files touched.

## Functional bugs
| # | Bug | Root cause | Fix | Files |
|---|-----|-----------|-----|-------|
| B1 | WhatsApp video/text "sent" but never delivered; logs showed `Connection Closed`. | Evolution instance logged out (device removed); app kept sending blindly. | Link-state check (cached 30s) before every send with a clear "disconnected - relink in Settings" error; relink panel. | `src/lib/evolution.ts`, `src/components/crm/WaLinkPanel.tsx`, `src/app/api/whatsapp/connection/route.ts` |
| B2 | Inbound WhatsApp replies rejected with 401. | Webhook registered with `webhookByEvents:true`, which appends `/event` into the `?token=` value. | Webhook set with `byEvents:false` on (re)link. | `src/lib/evolution.ts` |
| B3 | Lead search, status counts and bulk audiences only covered the newest 500 of 15,491 leads. | `/api/contacts` returned 500 rows and all filtering was client-side. | Server-side filters (`search,status,source,tag,assignedTo,eligible,limit`) + `summary=1` counts. | `src/app/api/contacts/route.ts`, `LeadsView.tsx`, `AudiencePicker.tsx`, `WhatsAppCenterView.tsx`, `CampaignsView.tsx` |
| B4 | Search results could flash an older query's rows. | Responses applied in arrival order. | Request ticket in `useApi`; stale responses ignored. | `src/lib/crm-client.ts` |
| B5 | Dashboard "activities per week" was wrong. | Counted only the 15 most recent activities. | Real per-week `count()`. | `src/app/api/stats/route.ts` |
| B6 | Offline banner promised later sync that never happened. | No write queue exists. | Honest text + network-only API in SW. | `pwa.tsx`, `public/sw.js` |

## Performance
| # | Issue | Fix |
|---|-------|-----|
| P1 | `/api/stats` loaded every contact, deal and follow-up (with full relations) to count them - ~0.96 s on production (15k leads). | Rewritten with `count` / `groupBy` / `aggregate`; only top-5 deals, 8 due follow-ups and 15 activities fetched. Response shape unchanged. Production timing after deploy: **not yet measured**. |
| P2 | `GET /api/team` loaded all contact IDs per member just to count them. | `_count: { contacts }`. |
| P3 | Leads view downloaded 500 full rows to compute filter counts. | `summary=1` (count + groupBy). |

Known, left as is (documented): CSV/IndiaMART/Meta import dedupe loads `phone,email` of all contacts (light columns; fine at 15k); campaign creation loads matching contacts before the 500 cap (POST only, admin only).

## Authorization changes (S3) - routes now admin-only (ADMIN or MANAGER)
hunter/*, leads/scrape*, leads/generate, ai/team*, ai/test, ai/chat (GET + POST: its context lists every lead), contacts/distribute, contacts/forward, contacts/bulk (assign, delete), contacts/[id] DELETE and owner change, settings PUT, autopilot/control POST, automations/run, auto-replies POST/PUT/DELETE, machines POST/PATCH/DELETE, clients POST/PATCH/DELETE + enrich/hunt/outreach/scrape/autopilot, whatsapp/connection POST, whatsapp/send POST, emails/test, import/indiamart, import/meta, uploads DELETE, team POST, team/[id] DELETE and privileged PATCH fields, enrich POST.

## Schema changes (non-destructive, additive only)
- `TeamMember.waInstance String?`, `Conversation.waInstance String?` (nullable, no unique constraint -> `db push` without data-loss flag).
- `waDelayMaxSec` default 120. No records deleted or rewritten.

## Follow-ups and AI Team (Dec 2026)
| # | Bug | Root cause | Fix | Files |
|---|-----|-----------|-----|-------|
| B7 | AI Team chat often showed "Request timed out" although the reply was saved later. | Browser gave every request 20 s; the AI chain (GLM -> Claude -> OpenRouter -> NVIDIA -> SDK) often needs longer and had no overall limit. | `apiFetch` takes `timeoutMs` (AI calls 120 s, long admin jobs 300 s); `aiChat` takes `budgetMs` / `perProviderMs` (interactive: 90 s total, 45 s per provider). | `src/lib/crm-client.ts`, `src/lib/ai-router.ts`, AI routes + views |
| B8 | AI said "5 overdue" while the page showed Overdue 0 / Today 5. | AI context counted `dueDate < now` as overdue and listed no "today" items. | Overdue = before today; context lists today / overdue / upcoming with lead names and owners, per-person counts, times in IST. | `src/app/api/ai/chat/route.ts` |
| B9 | Follow-up "today" was a day off between 00:00 and 05:30 IST. | Server runs in UTC and used its own midnight. | `lib/day-range.ts`: India day by default, browser sends `?tz=`. Used by follow-ups, stats and the AI context. | `src/lib/day-range.ts`, `api/followups`, `api/stats` |
| B10 | New follow-up: callers could not find their leads. | Lead list = newest 500 leads, no search. | `LeadPicker`: server-side search (callers: own leads, admins: all). | `src/components/crm/LeadPicker.tsx`, `FollowUpsView.tsx` |
| B11 | No way to schedule a follow-up from the Leads page. | Missing feature. | "Schedule follow-up" in the lead menu, bulk bar and lead drawer; `POST /api/followups/bulk` (max 500, Not-interested skipped, callers own leads only, task goes to lead owner). | `ScheduleFollowUpDialog.tsx`, `api/followups/bulk`, `lib/followup-plan.ts` |
| B12 | Follow-ups page opened on an empty "Overdue" tab; callers saw everyone's list first. | Fixed defaults. | Opens on the first tab with work; callers start on their own follow-ups. | `FollowUpsView.tsx` |
| B13 | AI chat history stopped updating after 40 messages; answers could list above their question. | `orderBy asc + take 40` returned the oldest 40; both rows saved with the same timestamp. | Newest 40 shown oldest-first; question saved before answer. Failed AI calls return 502 instead of saving an apology as a reply. | `src/app/api/ai/chat/route.ts`, `AiTeamView.tsx` |
| B14 | Claude fallback could never answer. | Configured model `claude-3-5-haiku-20241022` was retired (Feb 2026); the key also has no credit. | Retired ids map to `claude-haiku-5-5`; leading assistant turns dropped. Credit must be added by the owner. | `src/lib/ai-router.ts`, `SettingsView.tsx`, `api/hunter` |


## Lead types, groups of 400, own-number campaigns (Dec 2026)
| # | Bug | Root cause | Fix | Files |
|---|-----|-----------|-----|-------|
| B15 | AI Team answers took 1-2 min or timed out on the NVIDIA fallback. | The NVIDIA model "thought" for minutes before answering and the reasoning text leaked into replies. | NVIDIA now tries `nemotron-3-ultra` (max 30 s) then `nemotron-3.5-super`, thinking switched off, `<think>` text stripped (also for OpenRouter); stops on 401/403. | `src/lib/ai-router.ts`, `AiHunterView.tsx`, `SettingsView.tsx` |
| B16 | Follow-ups page flashed an empty "Today" list before the real tab loaded. | The list loaded before the counts that choose the opening tab. | List waits for the counts (skeleton meanwhile). | `FollowUpsView.tsx` |
| B17 | Campaigns page always warned "WhatsApp sending needs the Evolution API configured" and WhatsApp Center always said "not connected", even when it was set up. | The settings API never returns the key itself (it is masked), so the check `evolutionApiKey && ...` was always false. | Checks `configuredSecrets.evolutionApiKey`. | `CampaignsView.tsx`, `WhatsAppCenterView.tsx` |
| B18 | Saving the lead form could flip a Lost lead back to Contacted when the lead type was changed in the same save. | Type change on a Lost lead re-approaches it, and the form always sends the status too. | When a save carries both status and type, the status shown in the form wins; the type only labels the lead. A type alone (drawer, row menu, bulk) still re-approaches. | `src/app/api/contacts/[id]/route.ts` |
| B19 | Campaigns page downloaded 500 leads on every refresh without using them. | Left over from the old client-side count. | Removed; counts come from the server. | `CampaignsView.tsx` |
| B20 | E2E flakes: two "New Follow-up" buttons, "Inbox" heading matched twice, AI test hit the 60 s test limit. | Ambiguous locators; slow AI provider. | `.first()`, `exact: true`, AI test 120 s. | `tests/e2e/*.spec.ts` |

### New features in the same change
- **Lead types** (Fresh AI, Google AI, Plant to visit, Potential, Follow up, Quotation, Loan process, Order placed, Lost, Long term planning) replace Hot / Warm / Cold in the Leads page, lead drawer, follow-ups, bulk picker and campaigns. One-time guess for existing leads from TeleCRM tags / source (`dealer` tag is left as "Not set" for a person to decide).
- **Groups of 400** for all leads and per owner; new leads fill groups that have room; each group shows which campaigns it got, when and by whom, and the next group to send.
- **Own-number campaigns:** each person's WhatsApp campaign goes out from their own linked number, one campaign per number at a time (others queue), pause on disconnect, callers see only their own campaigns.

### Schema changes (non-destructive, additive only)
- `Contact`: `category String?`, `categoryAt DateTime?`, `groupNo Int?`, `ownerGroupNo Int?`, `ownerGroupOf String?` + indexes on `category`, `groupNo`, `ownerGroupNo`.
- `Campaign`: `groupNo Int?`, `groupScope String?`, `audienceLabel String?`, `createdById String?` (relation `CampaignsStarted`, `onDelete: SetNull`), `waInstance String?` + index `(groupScope, groupNo)`.
- All nullable: `prisma db push` runs without `--accept-data-loss`; no record is deleted or rewritten. The first upkeep run fills type + group numbers (raw SQL, `updatedAt` unchanged).
