# Database migrations

`schema.prisma` is the source of truth. `0_init/migration.sql` is the
baseline for databases that were created before migrations were introduced
(they were bootstrapped with `prisma db push`).

## Fresh deploys

```bash
npm run db:migrate:deploy   # applies prisma/migrations/0_init
```

## Existing databases (already have the tables)

Baseline the existing DB once so it stops expecting to re-apply history:

```bash
npx prisma migrate resolve --applied 0_init
```

From then on, use `npm run db:migrate` (dev) / `npm run db:migrate:deploy`
(production) instead of `db push`.

## Regenerating the baseline

The canonical way (requires network access to binaries.prisma.sh):

```bash
npx prisma migrate diff \
  --from-empty \
  --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/0_init/migration.sql
```

If `prisma migrate diff` cannot download its schema-engine binary, the same
DMMF (Prisma's own datamodel representation) can be used to produce the DDL
offline:

```bash
npm install --no-save @prisma/internals
node scripts/generate-baseline-migration.mjs > prisma/migrations/0_init/migration.sql
```

The offline generator is audited against `prisma/schema.prisma` for table /
column / index / foreign-key coverage, but its output is not guaranteed to be
byte-identical to `prisma migrate diff`. When the toolchain is available,
diff the two and prefer the `prisma migrate diff` output. Review the
regenerated `migration.sql` before committing — it is replayed verbatim on
every fresh deploy.
