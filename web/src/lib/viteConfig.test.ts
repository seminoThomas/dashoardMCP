import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const cfg = () => readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
const pkg = () => JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { dependencies: Record<string, string> };

test("vite.config.ts pre-empaqueta recharts y conserva las entradas previas", () => {
  const text = cfg();
  for (const dep of ["react", "react-dom/client", "react/jsx-dev-runtime", "react-markdown", "remark-gfm", "recharts"]) {
    assert.ok(text.includes(`"${dep}"`), `falta ${dep}`);
  }
});

test("package.json declara recharts ~2.15.4", () => {
  assert.equal(pkg().dependencies.recharts, "~2.15.4");
});
