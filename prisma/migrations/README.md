# Database migrations

`schema.prisma` is the source of truth. Historically this project used
`prisma db push` only, so there is no committed migration history yet.

## Generating the baseline migration (one-time, needs network)

`prisma migrate diff` downloads the `schema-engine` binary from
binaries.prisma.sh, which is unreachable from sandboxed/CI-less networks.
Run this once on a machine with normal internet access and commit the result:

```bash
mkdir -p prisma/migrations/0_init
npx prisma migrate diff \
  --from-empty \
  --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/0_init/migration.sql
printf 'provider = "mysql"\n' > prisma/migrations/migration_lock.toml
```

Review the generated `migration.sql` (it is replayed verbatim on every fresh
deploy) before committing.

## Fresh deploys

```bash
npm run db:migrate:deploy   # applies prisma/migrations/*
```

## Existing databases (already have the tables)

Baseline the existing DB once so it stops expecting to re-apply history:

```bash
npx prisma migrate resolve --applied 0_init
```

From then on, use `npm run db:migrate` (dev) / `npx prisma migrate deploy`
(production) instead of `db push --accept-data-loss` (which has been removed
from the default scripts — `db:push` now does a safe, loss-checked push).
