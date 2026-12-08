# Arceus CRM

Autonomous B2B sales & lead-generation CRM built with Next.js 16, React 19, Prisma (MySQL), Tailwind CSS, and shadcn/ui.

## Key Features

- **Dashboard & Autopilot Health**: Live KPI overview, revenue forecast, overdue follow-ups, engine heartbeat, quiet send-window indicator, review queue, and master autopilot pause/resume.
- **Leads & Deduplication**: Full lead directory with scoring, source tracking (`MANUAL`, `GOOGLE_MAPS`, `INDIA_MART`, `TRADE_FAIR`, `SCRAPER`, `WHATSAPP`, `CAMPAIGN`), CSV / IndiaMART / Meta Lead Ads import, bulk forwarding, round-robin split, and automatic phone/email/company deduplication.
- **9-Stage Manufacturing Pipeline**: Kanban + table board (`New Enquiry` → `Requirement` → `Quotation` → `Negotiation` → `PO & Advance` → `Manufacturing` → `Dispatch & Install` → `Won` / `Lost`) linked to a machine catalog.
- **Unified Inbox & AI Receptionist**: WhatsApp (Evolution API) & Email (SMTP) threads, priority-ordered keyword/regex auto-reply rules, business-hours away messages, AI reply drafting, and automatic intent classification (`QUALIFIED`, `NOT_INTERESTED`, `WRONG_NUMBER`).
- **AI Hunter & Client Finder**: Autonomous web-research hunters with city rotation, website-based ICP extraction, prospect hunting, and per-client daily outreach caps.
- **Bulk Campaigns & Follow-ups**: Humanized delay queues for Email & WhatsApp with media attachments, bounce auto-suppression, overdue reminders, and 6-agent AI team analysis.
- **PWA Ready**: Unified Desktop, Mobile, and Tablet installable web app (`standalone` + `window-controls-overlay`, keyboard shortcuts `Ctrl/Cmd+K` & `Alt+1..6`, offline banner, deep-linking push reminders). See [docs/PWA-SUPPORT.md](docs/PWA-SUPPORT.md) for the breakpoint matrix and platform-specific limitations, [docs/COMPLETE-SYSTEM-GUIDE.md](docs/COMPLETE-SYSTEM-GUIDE.md) for the complete markdown walkthrough, and illustrated Word (`.docx`) handbooks in [English](docs/Arceus-CRM-Guide-English.docx), [Hinglish](docs/Arceus-CRM-Guide-Hinglish.docx), [Hindi](docs/Arceus-CRM-Guide-Hindi.docx), and [Marathi](docs/Arceus-CRM-Guide-Marathi.docx).

## Quick Start

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment**

   ```bash
   cp .env.example .env
   # Set DATABASE_URL to your MySQL database
   ```

3. **Initialize database & optional demo data**

   ```bash
   npx prisma generate
   npm run db:push
   # Optional demo seed:
   # npx tsx scripts/seed.ts
   ```

4. **Run development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

   Requires Node.js >= 22. npm is the supported package manager (there is no Bun/Yarn lockfile — `package-lock.json` is the lockfile, and CI uses `npm ci`).

## Scripts

- `npm run dev` — Start Next.js development server on port 3000
- `npm run build` — Build production standalone bundle
- `npm start` — Run the standalone production server (`node .next/standalone/server.js`)
- `npm run lint` — Run ESLint checks
- `npm run typecheck` — Run TypeScript compiler checks (`tsc --noEmit`)
- `npm test` — Run unit tests (`node --test`)
- `npm run test:e2e` — Run Playwright end-to-end tests
- `npm run db:push` — `prisma db push` (loss-checked; no `--accept-data-loss`)
- `npm run db:migrate:deploy` — Apply committed migrations (`prisma migrate deploy`); see `prisma/migrations/README.md` for generating the `0_init` baseline and baselining existing databases

## Migrations & database changes

The project historically used `db push` only. `prisma/migrations/README.md`
documents (a) generating the one-time `0_init` baseline (requires network
access to binaries.prisma.sh), (b) `prisma migrate deploy` for fresh deploys,
and (c) `prisma migrate resolve --applied 0_init` for existing databases.
After the baseline lands, schema changes must go through migrations — do not
reintroduce `db push --accept-data-loss`.

## Security & Webhooks

- **Production requires `CRM_API_SECRET`.** Without it the middleware refuses all requests with HTTP 500 (fail-closed). Without it in development, the CRM runs in open single-user mode.
- Secrets in `Settings` (`smtpPass`, `evolutionApiKey`, `indiamartApiKey`, `metaVerifyToken`, and AI API keys incl. `openrouterApiKey`) are masked by `GET /api/settings` and preserved on partial `PUT /api/settings` updates.
- `WHATSAPP_WEBHOOK_SECRET`, `EMAIL_WEBHOOK_SECRET`, and `META_APP_SECRET` are **required for the corresponding webhook to process anything** — without them the endpoint returns HTTP 503 (WhatsApp also allows the Evolution API key from Settings as its token). There is no built-in default token.
- `/api/autopilot/health` requires the same session/key as every other API route (it exposes queue depths and client names — do not put it on an unauthenticated monitor).
- Backups from nightly maintenance are written to `db/backups/` (`.db.enc` / `.json.enc`) **encrypted at rest with AES-256-GCM** when `BACKUP_ENCRYPTION_KEY` or `CRM_API_SECRET` is set — set `BACKUP_ENCRYPTION_KEY` if you want backups to stay readable across secret rotation. With neither set (development mode) they fall back to plaintext with 0600 permissions. Backups contain customer PII and are git-ignored. Restore an encrypted backup with `node scripts/backup-decrypt.mjs db/backups/<file>.enc <output-path>` (0600).
- Secrets in `.env` may include `CRM_TZ_OFFSET_MINUTES` (minutes to ADD to local time to get UTC; India = `-330`) — defaults to IST.
- AI provider fallback chain: **GLM → Claude → OpenRouter (free `:free` models) → Gemini → NVIDIA → built-in GLM SDK**. Add keys in *Settings → AI keys*; every provider is optional and the first one that answers wins.
- Optional `OBSCURA_FETCH_URL`: Point to a self-hosted [Obscura](https://github.com/h4ckf0r0day/obscura) HTTP rendering sidecar (`node scripts/obscura-sidecar.mjs`) if you need headless JS-rendered fallback when scraping SPA websites; plain `fetch` (with stealth browser headers) + search-index fallback remains the zero-dependency default.

## CI

`.github/workflows/ci.yml` runs `npm ci`, `prisma generate`, `lint`, `typecheck` and the unit test suite on every PR and every push to `main`. Keep it green.
