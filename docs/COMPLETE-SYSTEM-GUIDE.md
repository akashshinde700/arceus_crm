# Arceus CRM — Complete Module, Screen & Backend Logic Guide

This handbook explains **every screen, dialog, tab, background job, database table, API endpoint, and safety guard** in Arceus CRM—written so anyone opening the app for the first time can trace exactly how data flows from lead discovery to deal closure.

---

## 1. High-Level Architecture

- **Frontend Shell (`src/app/page.tsx`)**: One unified React 19 / Next.js 16 Progressive Web App (`CrmApp`) with 13 views, URL deep-link sync (`/?view=...`), command palette (`Ctrl/Cmd+K`), keyboard shortcuts (`Alt+1..6`, `Alt+B`), notification bell, active user switcher, mobile drawer (`Sheet`), and thumb-friendly mobile tab bar.
- **State Store (`src/lib/store.ts` + `src/lib/crm-client.ts`)**: Zustand store holding active `view`, `currentUserId`, sidebar collapse state, and `dataVersion` counter to refresh views after mutations.
- **Database (`prisma/schema.prisma`)**: MySQL via Prisma ORM (`TeamMember`, `Contact`, `Machine`, `Deal`, `FollowUp`, `Activity`, `EmailLog`, `WhatsAppLog`, `Campaign`, `CampaignMessage`, `Conversation`, `Message`, `AutoReplyRule`, `HunterConfig`, `HunterRun`, `ClientProfile`, `ClientHunt`, `AiAgent`, `Notification`, `Settings`).
- **24/7 Background Scheduler (`src/instrumentation.ts` → `src/lib/scheduler.ts`)**: Starts automatically on server boot and ticks every **60 seconds**.

---

## 2. The 60-Second Autopilot Cycle (`src/lib/scheduler.ts`)

Every 60 seconds (`tick()`), the engine runs in strict order:

1. **Always-On Self-Healing (runs even if Master Pause is ON):**
   - `markSchedulerTick()`: Stamps heartbeat timestamp (`schedulerHeartbeat()` considers the engine healthy if last tick was `<= 180s` ago).
   - `reapStaleRuns()`: If the server crashed mid-hunt, any `HunterRun` or `ClientHunt` stuck in `RUNNING` too long is marked `FAILED` so it doesn't block future runs forever.
   - `reviveAutopilot()`: Any hunter or client hunt auto-paused after consecutive failures is cleanly revived with reset failure counters after **24 hours**.
2. **Master Pause Gate (`Settings.autopilotPaused`, 15s cache):**
   - When `true`, all **outbound** automation stops immediately.
   - **Inbound auto-replies stay ON 24×7** so incoming customer messages are never ignored.
3. **Outbound Automation Engines (when unpaused):**
   - `resumeCampaigns()`: Continues `PENDING` bulk campaign queues inside the IST send window.
   - `runAutomations()`: Checks overdue follow-ups, fires owner alerts (>24h overdue), customer nudges, and cool-down re-approach alerts.
   - `tickHunters()`: Runs due `HunterConfig` jobs with city rotation.
   - `tickClientAutomation()`: Runs due client hunts and daily-capped client outreach.
   - `tickEnrichment()`: Enriches leads missing email/phone/website (max 3 attempts).
   - `maybeDailyDigest()`: Posts daily summary, triggers 4 live AI Team agents (`aiAgentsAutoRun`), and runs `runNightlyMaintenance()` (DB backups + log cleanup).

---

## 3. Screen-by-Screen Deep Reference

### 3.1 Dashboard (`DashboardView.tsx` + `AutopilotHealthPanel.tsx`)
- **Purpose:** Daily command center showing revenue forecast, KPIs, overdue tasks, and live autopilot status.
- **API:** `GET /api/stats`, `GET /api/autopilot/control`, `POST /api/autopilot/control` (Pause / Resume / Force Tick).
- **Key Logic:**
  - **IST Send Window (`inSendWindow` in `src/lib/autopilot-health.ts`):** Converts current UTC time to IST (`+5.5h`) and enforces `sendWindowStartHour`–`sendWindowEndHour` (default `09:00–21:00 IST`).
  - **Needs Your Attention:** Live counters for hot replies, unread chats, overdue follow-ups, failed sends (24h), auto-flagged duplicates, and `doNotContact` leads.

### 3.2 Leads (`LeadsView.tsx`, `ImportDialog.tsx`, `LeadScraperDialog.tsx`)
- **Purpose:** Central prospect directory (`Contact` table) with lead scoring (`0–100`), star rating (`1–5`), tags, status (`NEW`, `CONTACTED`, `QUALIFIED`, `CUSTOMER`, `LOST`), and ownership.
- **6 Entry Paths:**
  1. Manual form (`POST /api/contacts`)
  2. CSV upload (`POST /api/import` + `src/lib/csv.ts`) — handles BOM, quoted commas, and flexible header matching.
  3. IndiaMART sync (`POST /api/import/indiamart`)
  4. Meta Lead Ads webhook (`POST /api/webhooks/meta` — verifies `X-Hub-Signature-256`)
  5. AI Lead Scraper modal (`POST /api/leads/scrape` → `/api/leads/scrape/import`)
  6. Autonomous `AI Hunter` / `Client Hunt`
- **Deduplication (`src/lib/dedupe.ts`):**
  - Strips `+91` / leading `0` to normalize Indian phone numbers to **last 10 digits**.
  - Normalizes email to lowercase and constructs `company|city` identity keys.
  - Prevents duplicate rows before inserting.
- **Enrichment (`src/lib/enrichment.ts`):**
  - Picks contacts missing `email`, `phone`, or `website` (`enrichAttempts < 3`).
  - Runs web search + SSRF-safe scraping (`isSafeExternalUrl`) + strict AI extraction (never invents details).
- **Bulk Actions & Suppression:**
  - Round-robin split assigns selected leads evenly across active team members.
  - Bulk forward with `forwardedNote`, bulk status update, or mobile tap-to-call (`tel:`) / email (`mailto:`).
  - `doNotContact = true` blocks all automated Email, WhatsApp, and Campaign outreach.

### 3.3 Pipeline (`PipelineView.tsx`)
- **Purpose:** Visual Kanban board & Table view for B2B machinery/equipment deals (`Deal` model).
- **9 Stages:** `NEW_ENQUIRY` → `REQUIREMENT` → `QUOTATION` → `NEGOTIATION` → `PO_ADVANCE` → `MANUFACTURING` → `DISPATCH_INSTALL` → `WON` / `LOST`.
- **Key Fields & Logic:** Links `Contact`, `Machine` catalog (`GET /api/machines`), `quantity`, `quoteNumber`, `value`, `probability (0–100%)`, and `expectedCloseDate`. Updating stage (`PATCH /api/deals/[id]`) logs a `STAGE_CHANGE` entry in `Activity` and stamps `closedAt` on `WON`/`LOST`.

### 3.4 Follow-ups (`FollowUpsView.tsx` + `src/lib/automations.ts`)
- **Purpose:** Manage `CALL`, `EMAIL`, `WHATSAPP`, `MEETING`, and `TASK` reminders.
- **Automation Escalation:**
  1. **Browser/PWA Push Reminder:** `CrmApp` checks due tasks every 60s and fires `pushReminderNotification()`, whose click deep-links to `/?view=followups`.
  2. **24h Overdue Owner Alert:** Stamps `ownerAlertedAt` and posts an urgent notification.
  3. **Auto Customer Nudge:** After configured overdue days (inside send window), sends a polite WhatsApp/Email nudge and stamps `customerNudgedAt`.
  4. **Cool-Down Re-Approach:** When a `LOST` lead's cool-down period ends, notifies the owner (`cooldownNotified`) to review and optionally re-approach.

### 3.5 Clients — Agency Lead-Gen Mode (`ClientsView.tsx`, `client-scraper.ts`, `client-automation.ts`)
- **Purpose:** Run lead generation and outreach **on behalf of agency clients** under their own brand/pitch.
- **Flow:**
  1. **Add Website → Deep Scrape (`runClientScrape`):** Fetches `/`, `/contact`, `/about`, `/services` (guarded by `isSafeExternalUrl`; falls back to `OBSCURA_FETCH_URL` if configured for JS SPAs, or live search snippets if blocked).
  2. **AI Understanding:** Extracts `about`, `businessModel`, `targetAudience`, `icpBusinessTypes`, `icpLocations`, `pitchAngle`, `senderName`, `emailSubject`, `emailBody`, and `waBody`.
  3. **Client Hunt (`startClientHunt`):** Hunts ICP buyers in rotating locations, tags contacts with `clientId`, and auto-enriches missing details.
  4. **Autopilot Tab (`tickClientAutomation`):** Schedules recurring hunts (`Hunt every`, `Prospects / hunt`, `Min score`) and daily-capped outreach (`Channel`, `Max per day`, `Only score >=`). **3 consecutive failed hunts** auto-pause hunting (`autoPaused`) until revived.

### 3.6 Unified Inbox, Auto-Replies & Intent (`InboxView.tsx`, `auto-reply.ts`, `reply-intent.ts`)
- **Purpose:** Single workspace for incoming & outgoing WhatsApp and Email threads (`Conversation` + `Message`).
- **Auto-Reply Order (`auto-reply.ts`):**
  1. Business hours check → outside hours sends Away Message.
  2. Priority-sorted rules (`CONTAINS_ANY`, `CONTAINS_ALL`, `REGEX`, testable live via `POST /api/auto-replies/test`).
  3. AI fallback answer using machine catalog & company info.
- **Intent Classification (`reply-intent.ts`):**
  - `QUALIFIED`: Updates contact status, fires Hot Reply notification, and supports one-click AI reply drafting (`POST /api/conversations/[id]/suggest`).
  - `NOT_INTERESTED` / `WRONG_NUMBER`: Immediately marks `status = "LOST"`, `doNotContact = true`, and stamps `notInterestedAt`.

### 3.7 Email, WhatsApp & Bulk Campaigns (`EmailCenterView`, `WhatsAppCenterView`, `CampaignsView`)
- **Email (`src/lib/mailer.ts`):** Nodemailer SMTP with `textToHtml` HTML-escaping and live test (`POST /api/emails/test`).
- **WhatsApp (`src/lib/evolution.ts`):** Evolution API text + media (`APP_BASE_URL`) with status tracking in `WhatsAppLog`.
- **Upload Safety (`src/lib/security.ts`):** Uploads are confined strictly to `public/uploads/*` (`resolveSafeAttachmentPath`); SVG, HTML, and JS files are rejected to prevent stored XSS.
- **Campaign Queue (`src/lib/campaign-queue.ts`):** Creates `CampaignMessage` rows (`PENDING`/`SENT`/`FAILED`/`SKIPPED`), renders `{{name}}`/`{{company}}`/`{{city}}`, applies random jitter delays, suppresses hard bounces and `doNotContact` contacts, and pauses/resumes across quiet hours.

### 3.8 AI Hunter (`AiHunterView.tsx` + `ai-hunter.ts` + `lead-scraper.ts`)
- **Purpose:** Recurring autonomous B2B prospect finder (`HunterConfig` + `HunterRun`).
- **Logic:** Rotates through target cities on each run, scores leads (`0–100`), deduplicates before import, logs every run (`found`, `imported`, `queries`), and pauses after **5 consecutive failures** (auto-revives after 24h).

### 3.9 AI Team (`AiTeamView.tsx` + `ai-agents.ts`)
- **4 Live Database Agents:**
  - **Riya (`sdr`):** Creates `HIGH` follow-up + intro note for fresh hot leads (`NEW`, `score >= 70`) without a pending task.
  - **Arjun (`followup`):** Schedules WhatsApp follow-up for `CONTACTED`/`QUALIFIED` leads idle 5+ days.
  - **Meera (`analyst`):** Computes live stage totals, stuck deals, and top source → posts `AI Analyst Insights` notification.
  - **Dev (`support`):** Closes `OPEN` threads silent for 7+ days into `RESOLVED`.

### 3.10 Team, Settings, Multi-AI & Security (`TeamView`, `SettingsView`, `ai-router.ts`, `middleware.ts`)
- **Team (`TeamView.tsx`):** Manage `ADMIN`, `MANAGER`, `REP` roles, active flags, and user switching in topbar.
- **5-Provider AI Fallback (`src/lib/ai-router.ts`):** `GLM` → `Claude` → `Gemini` → `NVIDIA NIM` → `Built-in SDK` (45s timeout each; testable via `POST /api/ai/test`).
- **Secret Masking (`GET/PUT /api/settings`):** Masks stored credentials and exposes `configuredSecrets` booleans; partial updates preserve existing secrets.
- **Auth & Webhooks (`src/middleware.ts`, `src/lib/auth.ts`):** Optional `CRM_API_SECRET` enforces Bearer / `x-api-key` / HMAC-signed `arceus_session` cookie (`/api/auth`). Webhooks validate `WHATSAPP_WEBHOOK_SECRET`, `EMAIL_WEBHOOK_SECRET`, and `META_APP_SECRET`.
- **Backups (`src/lib/maintenance.ts`):** Nightly MySQL/SQLite backups to `db/backups/` and old log pruning.

---

## 4. Unified Desktop, Tablet & Mobile PWA

See [docs/PWA-SUPPORT.md](./PWA-SUPPORT.md) for the full breakpoint matrix (`320px–2560px+`), keyboard shortcuts (`Ctrl/Cmd+K`, `Alt+1..6`, `Alt+B`), service worker caching rules (`NEVER_CACHE` `/api/settings`, `/api/auth`, `/api/webhooks/*`), and honest browser/OS installation notes.
