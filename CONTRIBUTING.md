# Contributing

## Setup

1. Node.js >= 22 (`node --version`)
2. `npm install` (npm is the supported package manager; there is no Bun/Yarn lockfile)
3. `cp .env.example .env` and set `DATABASE_URL`
4. `npx prisma generate && npm run db:push`
5. `npm run dev`

## Before sending a PR

```bash
npm run lint       # 0 errors required
npm run typecheck  # npx prisma generate must have run once
npm test           # unit tests (node:test)
```

CI runs the same three steps on every PR — a red CI will not be merged.

## Conventions

- TypeScript strict; path alias `@/*` -> `./src/*`.
- API routes live in `src/app/api/**/route.ts` and rely on `src/proxy.ts` (Next 16 name for middleware)
  for authentication when `CRM_API_SECRET` is set. Destructive/admin-only
  routes additionally use `requireAdmin` from `src/lib/admin.ts`.
- Route files may only export HTTP verbs (+ Next config) — put helpers in
  `src/lib/` and unit-test them (`tests/unit/`).
- Never log or return raw secrets; use `sanitizeSettings` from
  `src/lib/settings-sanitize.ts`.
- Don't commit `.env`, `db/backups/`, or anything with PII.
