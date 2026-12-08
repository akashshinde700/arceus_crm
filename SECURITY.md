# Security Policy

## Supported versions

`main` is the only supported line. This repository is a single-instance,
self-hosted CRM — upgrade by merging/rebasing from `main`.

## Reporting a vulnerability

Please do **not** open a public GitHub issue for security reports.

Instead, contact the repository owner privately (GitHub: @akashshinde700)
with:

- what you found,
- where (file/line/route),
- how to reproduce or a proof of concept,
- the impact you believe it has.

You will get an acknowledgement within 72 hours and a fix timeline after
triage. If the report is valid, you will be credited in the release notes
unless you prefer to remain anonymous.

## Scope notes for self-hosters

- `CRM_API_SECRET` is mandatory in production — the middleware fails closed
  (HTTP 500) without it.
- Inbound webhooks (`/api/webhooks/*`) require `WHATSAPP_WEBHOOK_SECRET` /
  `EMAIL_WEBHOOK_SECRET` / `META_APP_SECRET`; without them they return 503 and
  process nothing.
- Backups written by the nightly maintenance live in `db/backups/` with
  owner-only (0600) permissions and are git-ignored. They contain customer
  PII — protect the host accordingly.
