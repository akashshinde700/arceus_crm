/**
 * Generate prisma/migrations/0_init/migration.sql from prisma/schema.prisma.
 *
 * Why this exists: `prisma migrate diff` downloads a schema-engine binary
 * from binaries.prisma.sh. On networks where that is unreachable, this
 * script produces an equivalent MySQL DDL baseline from the same DMMF
 * (datamodel) that Prisma itself uses. Review the diff between this output
 * and a real `prisma migrate diff` whenever the toolchain is available.
 *
 * Usage (one-time, needs network for the tool itself):
 *   npm install --no-save @prisma/internals@6.11.1
 *   node scripts/generate-baseline-migration.mjs > prisma/migrations/0_init/migration.sql
 *
 * It prints the DDL to stdout. Tables are created without FK constraints;
 * all foreign keys are added with ALTER TABLE at the end so creation order
 * never matters.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { createRequire } from "node:module";

const require = createRequire(process.cwd() + "/");
const { getDMMF } = require("@prisma/internals");

const SCHEMA = process.argv[2] || path.join(process.cwd(), "prisma", "schema.prisma");

const dmmf = await getDMMF({ datamodel: readFileSync(SCHEMA, "utf8") });
const models = dmmf.datamodel.models;
const docIndexes = dmmf.datamodel.indexes; // document-level: normal | unique | id

const escape = (s) => String(s).replace(/'/g, "''");
const ident = (s) => "`" + String(s).replace(/`/g, "``") + "`";

function columnType(f) {
  switch (f.type) {
    case "String":
      if (!f.nativeType) return "VARCHAR(191)";
      const [name, args] = f.nativeType;
      if (name === "Text") return "TEXT";
      if (name === "MediumText") return "MEDIUMTEXT";
      if (name === "LongText") return "LONGTEXT";
      if (name === "VarChar") return `VARCHAR(${args?.[0] ?? 191})`;
      throw new Error(`Unsupported native type: ${name} (${f.name})`);
    case "Int":
      return "INTEGER";
    case "Float":
      return "DOUBLE";
    case "Boolean":
      return "BOOLEAN";
    case "DateTime":
      return "DATETIME(3)";
    default:
      throw new Error(`Unsupported field type: ${f.type} (${f.name})`);
  }
}

function columnDefault(f) {
  const d = f.default;
  if (d === undefined || d === null) return null;
  if (typeof d === "string") return `DEFAULT '${escape(d)}'`;
  if (typeof d === "number") return `DEFAULT ${d}`;
  if (typeof d === "boolean") return `DEFAULT ${d ? "TRUE" : "FALSE"}`;
  if (typeof d === "object") {
    if (d.name === "now") return "DEFAULT CURRENT_TIMESTAMP(3)";
    if (d.name === "cuid" || d.name === "uuid" || d.name === "autoincrement") return null; // client-side
    if (d.name === "dbgenerated") return null; // not used in this schema
    throw new Error(`Unsupported default: ${d.name} (${f.name})`);
  }
  return null;
}

function indexName(table, fields, suffix) {
  return `${table}_${fields.join("_")}_${suffix}`;
}

function isScalar(f) {
  return f.kind === "scalar";
}

const lines = [];
lines.push("-- Baseline migration generated from prisma/schema.prisma");
lines.push("-- Regenerate with: node scripts/generate-baseline-migration.mjs > prisma/migrations/0_init/migration.sql");
lines.push("");

const fks = [];
const createdIndexes = new Set();

for (const model of models) {
  const table = model.dbName || model.name;
  const cols = [];
  for (const f of model.fields) {
    if (!isScalar(f)) continue;
    const parts = [ident(f.name), columnType(f), f.isRequired ? "NOT NULL" : "NULL"];
    const def = columnDefault(f);
    if (def) parts.push(def);
    cols.push("    " + parts.join(" "));
  }
  const constraints = [];
  const pkField = model.fields.find((f) => f.isId);
  if (pkField) constraints.push(`    PRIMARY KEY (${ident(pkField.name)})`);

  // field-level @unique
  for (const f of model.fields) {
    if (f.isUnique && !f.isId && isScalar(f)) {
      const name = indexName(model.name, [f.name], "key");
      constraints.push(`    UNIQUE INDEX ${ident(name)}(${ident(f.name)})`);
      createdIndexes.add(name);
    }
  }
  // document-level indexes + uniques (@@index, @@unique)
  for (const idx of docIndexes) {
    if (idx.model !== model.name) continue;
    const fields = idx.fields.map((x) => x.name);
    if (idx.type === "id") continue;
    if (idx.type === "unique") {
      const name = indexName(model.name, fields, "key");
      if (createdIndexes.has(name)) continue;
      constraints.push(`    UNIQUE INDEX ${ident(name)}(${fields.map(ident).join(",")})`);
      createdIndexes.add(name);
    } else if (idx.type === "normal") {
      const name = indexName(model.name, fields, "idx");
      if (createdIndexes.has(name)) continue;
      constraints.push(`    INDEX ${ident(name)}(${fields.map(ident).join(",")})`);
      createdIndexes.add(name);
    }
  }

  lines.push(`CREATE TABLE ${ident(table)} (`);
  lines.push([...cols, ...constraints].join(",\n"));
  lines.push(") DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;");
  lines.push("");

  // foreign keys (added after all tables exist)
  for (const f of model.fields) {
    if (f.kind !== "object" || !f.relationFromFields || f.relationFromFields.length === 0) continue;
    const target = f.type; // model name
    const onDeleteMap = { SetNull: "SET NULL", Cascade: "CASCADE", Restrict: "RESTRICT", NoAction: "NO ACTION", SetDefault: "SET DEFAULT" };
    const onDelete = onDeleteMap[f.relationOnDelete] || "";
    if (!["CASCADE", "SET NULL", "RESTRICT", "NO ACTION", "SET DEFAULT"].includes(onDelete)) {
      console.error(`WARN: relation ${model.name}.${f.name} has no onDelete behavior; skipped FK`);
      continue;
    }
    const local = f.relationFromFields.map(ident).join(",");
    for (const ff of f.relationFromFields) {
      fks.push(
        `ALTER TABLE ${ident(table)} ADD CONSTRAINT ${ident(`${model.name}_${ff}_fkey`)} ` +
          `FOREIGN KEY (${ident(ff)}) REFERENCES ${ident(target)}(${ident("id")}) ON DELETE ${onDelete} ON UPDATE CASCADE;`
      );
    }
  }
}

lines.push(...fks);
lines.push("");
process.stdout.write(lines.join("\n"));
