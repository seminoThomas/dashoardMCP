import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test(".gitignore incluye la carpeta data/", () => {
  const lines = readFileSync(new URL("../../.gitignore", import.meta.url), "utf8").split(/\r?\n/);
  assert.ok(lines.includes("data/"));
});
