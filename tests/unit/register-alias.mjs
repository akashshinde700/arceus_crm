import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "../..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    // Next ships CJS entry points without an "exports" map; strict ESM needs the file
    if (specifier === "next/server") {
      return nextResolve("next/server.js", context);
    }
    if (specifier === "@/lib/db") {
      return nextResolve(pathToFileURL(path.join(root, "tests/unit/mock-db.mjs")).href, context);
    }
    if (specifier.startsWith("@/")) {
      const rel = specifier.slice(2);
      const candidates = [
        path.join(root, "src", rel + ".ts"),
        path.join(root, "src", rel + ".tsx"),
        path.join(root, "src", rel, "index.ts"),
        path.join(root, "src", rel),
      ];
      for (const c of candidates) {
        if (existsSync(c)) {
          return nextResolve(pathToFileURL(c).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
