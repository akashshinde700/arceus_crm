# CRM PWA Audit

Files: `public/sw.js`, `public/manifest.json`, `public/offline.html`, `src/components/crm/pwa.tsx`, `docs/PWA-SUPPORT.md`.

## Before (sw.js v4)
- `GET /api/*` responses were cached (stale-while-revalidate) -> customer data (leads, conversations, team incl. password hashes) stored in Cache Storage and readable after logout.
- `/` precached at install -> cached the login redirect, not the app.
- Offline banner said changes would sync later, but nothing queued them -> misleading ("fake success").

## After (sw.js v5)
| Area | Behaviour |
|------|-----------|
| Static assets (`/_next/static`, images, fonts) | cache-first (no customer data) |
| `/api/*`, `/uploads/*` | network-only, never cached; offline -> `503 {"error":"offline"}` so the UI shows a real error |
| Navigations | network-first; offline -> last cached shell, else `/offline.html` |
| Precache | `/offline.html`, manifest, icons (no `/`) |
| Logout | `CLEAR_DATA` message + client deletes `*runtime*` caches |
| Updates | new SW waits; tab shows "update ready"; activates on `SKIP_WAITING`; old caches deleted on activate |
| Offline banner | "Offline - changes will not save until you reconnect" |

## Checklist
- [x] Installable manifest + icons (existing, unchanged)
- [x] No sensitive API data in Cache Storage (E2E `pwa.spec.ts` asserts `/api/contacts` is not cached)
- [x] Honest offline saves (E2E `workflows.spec.ts` "saving while offline shows an error, never a fake success")
- [x] Offline fallback page
- [x] Cache cleared on logout
- [ ] Background sync / offline write queue - intentionally **not** added (would need conflict handling; current behaviour is an honest error)
- [ ] Lighthouse PWA score - not run in this audit
