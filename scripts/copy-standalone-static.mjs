/**
 * Cross-platform replacement for `cp -r .next/static .next/standalone/.next/ && cp -r public .next/standalone/`.
 * Copies the static assets and public/ into the standalone output so `npm start` serves them.
 */
import { cpSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const jobs = [
  [".next/static", ".next/standalone/.next/static"],
  ["public", ".next/standalone/public"],
];
for (const [from, to] of jobs) {
  const src = path.join(root, from);
  const dest = path.join(root, to);
  if (!existsSync(src)) continue;
  mkdirSync(path.dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
  console.log(`[build] copied ${from} -> ${to}`);
}
