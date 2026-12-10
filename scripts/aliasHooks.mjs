// Resolves the "@/..." alias under src/ for the Node test runner (same rule as tsconfig paths).
import { pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";

const srcRoot = path.resolve(import.meta.dirname, "../src");

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const base = path.join(srcRoot, specifier.slice(2));
    for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
      if (fs.existsSync(candidate)) return nextResolve(pathToFileURL(candidate).href, context);
    }
  }
  return nextResolve(specifier, context);
}
