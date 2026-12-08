# CRM Security Audit

Scope: Next.js API routes (`src/app/api/**`), auth/session, data exposure, service worker.
Method: code review of every route + checks against the production database / API where noted.

## Findings and status

| # | Severity | Finding | Evidence | Status |
|---|----------|---------|----------|--------|
| S1 | Critical | `PATCH /api/team/[id]` had no authorization: any signed-in user could change any member's role or password (privilege escalation to ADMIN). | Code review of `src/app/api/team/[id]/route.ts` | **Fixed** - non-admins may edit only their own `name`, `phone`, `color`; role/active/password/email changes need ADMIN or MANAGER. |
| S2 | Critical | `passwordHash` returned to the browser. `/api/contacts` included the full `assignedTo` TeamMember row; production response contained the hash 463 times. | Counted in production `/api/contacts` output | **Fixed** - Prisma client now omits `teamMember.passwordHash` globally (`src/lib/db.ts`); only login/password routes opt back in. Contacts/stats/team includes also narrowed to `{id,name,color,role}`. |
| S3 | High | ~50 mutating routes had no role check (settings, automations, machines, clients, imports, AI tools, WhatsApp connection, bulk delete/assign...). | Route-by-route review | **Fixed** - `requireAdmin()` (`src/lib/admin.ts`) added to admin-only methods; ADMIN and MANAGER count as admin (owner decision). Full list in CRM_BUGS_AND_FIXES.md. |
| S4 | High | `GET /api/automations/run` executed automations - a plain link/prefetch could trigger outreach. | Code review | **Fixed** - GET now goes through the same admin-checked `POST` handler. |
| S5 | High | No brute-force protection on login, API-secret login or password change. | Code review | **Fixed** - `src/lib/rate-limit.ts`: 8 failures / 15 min per IP+account, answers 429 with `Retry-After`. In-memory (resets on restart, per PM2 process) - documented limitation. |
| S6 | High | Service worker cached every `GET /api/*` response (leads, chats, team) in Cache Storage; data survived logout on shared devices. | `public/sw.js` v4 | **Fixed** - SW v5: `/api/` and `/uploads/` are network-only, never cached; logout posts `CLEAR_DATA` and deletes runtime caches; old caches dropped on activate. |
| S7 | Medium | API-secret session cookie set without `secure`. | `src/app/api/auth/route.ts` | **Fixed** - `secure` in production. |
| S8 | Medium | Non-admins could reassign leads (PATCH `assignedToId`, bulk assign, create-with-owner, import-with-owner). | Code review | **Fixed** - admin-only; non-admin creates/imports are assigned to the creator. |
| S9 | Medium | Server SSH password stored in `.dbg.py` in the working tree (untracked). | File present locally | **Open - owner action**: delete the file and rotate the server password. It was never committed. |
| S10 | Low | Rate limiter is in-memory; multiple PM2 instances each keep their own counters. | Design | Accepted for now (single instance in production). Move to DB/Redis if scaled out. |
| S11 | Info | Data-access policy: callers can read all leads, not only their own. | `GET /api/contacts` has no owner filter | **Decision needed** - not changed (changing it would hide data from current users). |

## Verified
- Unit tests for `admin.ts` role resolution and `rate-limit.ts` (see CRM_TEST_RESULTS.md).
- E2E `Security & test endpoints` suite (settings secrets masked, attachment path traversal blocked).
- `tsc --noEmit` and ESLint clean.

## Not verified
- Fixes are **not yet deployed**; production still runs the previous build until deploy.
- No external penetration test was performed.
