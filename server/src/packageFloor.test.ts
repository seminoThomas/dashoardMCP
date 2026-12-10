import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { dependencies: Record<string, string> };
test("piso del SDK del Dashboard ^1.31.0 (TCT-04)", () => {
  assert.equal(pkg.dependencies["@modelcontextprotocol/sdk"], "^1.31.0");
});
