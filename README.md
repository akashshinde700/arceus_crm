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
   # bun run scripts/seed.ts
   ```

4. **Run development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

## Scripts

- `npm run dev` — Start Next.js development server on port 3000
- `npm run build` — Build production standalone bundle
- `npm run lint` — Run ESLint checks
- `npm run typecheck` — Run TypeScript compiler checks (`tsc --noEmit`)
- `npm test` — Run unit tests (`node --test`)
- `npm run test:e2e` — Run Playwright end-to-end tests

## Security & Webhooks

- Secrets in `Settings` (`smtpPass`, `evolutionApiKey`, `indiamartApiKey`, `metaVerifyToken`, and AI API keys incl. `openrouterApiKey`) are masked by `GET /api/settings` and preserved on partial `PUT /api/settings` updates.
- Set `CRM_API_SECRET` in `.env` to protect `/api/*` endpoints with bearer/API-key or signed session cookie authentication.
- Set `WHATSAPP_WEBHOOK_SECRET`, `EMAIL_WEBHOOK_SECRET`, and `META_APP_SECRET` to enforce authentication on inbound webhook routes.
- AI provider fallback chain: **GLM → Claude → OpenRouter (free `:free` models) → Gemini → NVIDIA → built-in GLM SDK**. Add keys in *Settings → AI keys*; every provider is optional and the first one that answers wins.
- Optional `OBSCURA_FETCH_URL`: Point to a self-hosted [Obscura](https://github.com/h4ckf0r0day/obscura) HTTP rendering sidecar (`node scripts/obscura-sidecar.mjs`) if you need headless JS-rendered fallback when scraping SPA websites; plain `fetch` (with stealth browser headers) + search-index fallback remains the zero-dependency default.
