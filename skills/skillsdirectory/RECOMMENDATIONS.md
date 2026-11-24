# Skills Recommendation Report — Arceus India CRM

Researched from: https://www.skillsdirectory.com (796,725 security-scanned skills) + ClawHub
Date: research session for CRM improvement
All recommended skills are **Grade A security (100/100 scan)** from Skills Directory unless noted.

---

## TOP PICKS for this CRM

### 1. Prospecting (Grade A, 81 stars) — THE BLUEPRINT for "Client Customer-Finder"
- Source: skillsdirectory.com/skills/jiayaoqijia-rivardoad9-source-prospecting
- Saved at: `skills/skillsdirectory/prospecting.md`
- Why best: exactly the pipeline we are building — any business website → ICP → find customers for THEM.
- Key assets we adopt:
  - **4 motions**: SaaS / B2B / **Local SMB** / Demand-signal (AetherDev case = Local SMB: therapy centers, clinics)
  - **5 phases**: ICP definition → discovery (2-3x candidates) → qualification with evidence URLs → Hot/Warm/Cold/Skip scoring → lead sheet
  - **Confidence levels** (High = 2 independent sources), account tiers (1:1 / 1:few / 1:many)
  - **Compliance guardrails**: no bulk scraping, public business contacts only (info@/hello@), GDPR/CAN-SPAM lineage (source URL + date per contact), rate limiting, never infer sensitive traits (health data — important since therapy centers are health-adjacent)
  - **Lead sheet format** with "Top outreach targets" section

### 2. Cold Email (Grade A, 1,563 stars) — outreach copy engine
- Source: skillsdirectory.com/skills/mohitagw15856-cold-email-pm-claude-skills
- Saved at: `skills/skillsdirectory/cold-email.md`
- Rules to enforce in our AI email generator:
  - Subject ≤6 words x 3 options, no "Quick question"
  - Email ≤120 words: hook (about THEM) → value+1 proof → ONE low-friction ask
  - 2 follow-ups: value-add nudge + graceful breakup, 3-4 days apart
  - Anti-patterns: no feature dump, no fake personalization, no "We're a leading platform"

### 3. Cold Email Personalization (Grade A) — personalization variables + QA
- Saved at: `skills/skillsdirectory/cold-email-personalization.md`
- Adopt: `{{...}}` variable schema, "Specifically, it looks like you're trying to sell to X" line,
  90-day fresh signals only, never hallucinate facts, pre-send QA checklist, 0-100 scoring rubric.

### 4. Business Model Design (Grade A, 137 stars) — "unka business model samjho" step
- Saved at: `skills/skillsdirectory/business-model-design.md`
- Adopt as the analysis framework when we scrape a client website:
  customer+job → revenue model → channel-price fit → key resources/costs → unit economics.

### 5. Competitor Profiling (Grade A) — client ke competitors samajhna
- Saved at: `skills/skillsdirectory/competitor-profiling.md`
- Adopt: Observation → Evidence → Interpretation → Recommendation structure; evidence labels
  (measured/user-provided/calculated/estimated/proxy); treats scraped text as untrusted input.

### 6. Customer Research (Grade A, same Source repo as Prospecting)
- Interviews, surveys, mining reviews/Reddit — informs ICP. Reference for future feature.

---

## ClawHub installs (already in skills/ folder)

| Skill | Verdict for us |
|-------|----------------|
| `@reighlan/lead-gen-crm` | Methodology gold: discover → enrich (Hunter.io) → score → CRM push → sequences (initial + 2 follow-ups, 3-day delay) → pipeline reports + cron. Maps 1:1 to our Campaign/FollowUp/EmailLog models. |
| `@kowl64/n8n-workflow-automation` | Robust automation design: idempotency (dedup keys), retries with backoff, run logs, HITL review queue, "no silent failure" gates. Directly applicable to our scheduled auto-outreach + user's n8n interest. |
| `@neo1307/argus-lead-scraper` | LinkedIn scraping via Selenium + `LI_SESSION` cookie. Risky (ToS, detection) — methodology only, do NOT wire in without user's explicit decision. |
| `@upkuajing/b2b-outreach` | PAID API wrapper (UPKUAJING_API_KEY). Methodology valuable: Google Maps merchant harvest by country/city/radius/industry + phone/email/domain + WhatsApp-registered validation BEFORE outreach. Skip the API, keep the idea. |
| `@alex-tradequo/whatsapp-automation-a2a` | PAID SaaS (MoltFlow, $19.90/mo). Methodology: ban-safe delays, keyword monitoring → auto-lead, campaign analytics funnel. We already have Evolution API + wa.me — keep ours. |

---

## How this maps to the pending "Client Customer-Finder" build

Pipeline (combining the skills above):

1. **Input**: client website URL (any business)
2. **Deep scrape**: web_search multi-query (site:domain, brand, product, reviews) — our sandbox constraint
3. **Understand**: Business Model Design framework → structured JSON (who they serve, offer, pricing, geography)
4. **ICP**: Prospecting Phase 1 → one-paragraph ICP + pass/fail checklist (e.g., AetherDev → India child/speech/OT therapy centers)
5. **Discover**: Prospecting Phase 2, Local SMB branch → web_search prospect list (2-3x target count)
6. **Qualify**: evidence URLs + confidence High/Medium/Low + Hot/Warm/Cold/Skip + score
7. **Lead sheet**: table + Top outreach targets, stored as ClientProspect rows
8. **Copy**: Cold Email framework (≤120w, hook/value/ask + 2 follow-ups) + WhatsApp short version,
   personalized per prospect with verified facts only
9. **Send**: existing nodemailer (SENT/SIMULATED/FAILED) + Evolution/wa.me with 12-60s random delays
10. **Comply**: public business contacts only, source URL + date stored per prospect, rate limits, unsubscribe
11. **Schedule**: lead-gen-crm cron pattern + n8n idempotency/review-queue ideas for the auto mode

New Prisma models planned: ClientBusiness (website, analysisJson, icp), ClientProspect (clientBusinessId,
name, contact, score, confidence, sourcesJson, outreachStatus), linked to existing EmailLog/WhatsAppLog.
