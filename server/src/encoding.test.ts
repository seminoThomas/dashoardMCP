import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const EXCLUDED = new Set(["node_modules", ".git", ".superpowers", "data", "dist", "test-results", "playwright-report"]);
const REPLACEMENT_CHAR = String.fromCodePoint(0xfffd);
const EXTS = new Set([".ts", ".tsx", ".css", ".md", ".json", ".html"]);

function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!EXCLUDED.has(e.name)) yield* walk(join(dir, e.name));
    } else if (EXTS.has(extname(e.name))) yield join(dir, e.name);
  }
}

test("todos los archivos de texto del repo son UTF-8 válido y sin U+FFFD", () => {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const bad: string[] = [];
  for (const file of walk(ROOT)) {
    try {
      if (decoder.decode(readFileSync(file)).includes(REPLACEMENT_CHAR)) bad.push(`${file} (contiene U+FFFD)`);
    } catch {
      bad.push(`${file} (UTF-8 inválido)`);
    }
  }
  assert.deepEqual(bad, []);
});
