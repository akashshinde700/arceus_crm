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
