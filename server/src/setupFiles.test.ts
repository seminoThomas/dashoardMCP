import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

test("la plantilla de entorno se llama .env.example", () => {
  assert.ok(existsSync(new URL(".env.example", root)), "falta .env.example");
  assert.ok(!existsSync(new URL("env.example", root)), "queda el env.example viejo");
});

test(".env.example declara las variables obligatorias sin valor", () => {
  const values = new Map(
    read(".env.example")
      .split(/\r?\n/)
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim()]),
  );
  for (const name of ["MCP_HTTP_KEY", "HELMCODE_API_KEY", "DASHBOARD_TOKEN"]) {
    assert.ok(values.has(name), `falta ${name}`);
    assert.equal(values.get(name), "", `${name} no debe traer valor`);
  }
  assert.ok(values.has("MCP_URL"), "falta MCP_URL");
});

test(".gitignore no ignora .env.example", () => {
  const lines = read(".gitignore").split(/\r?\n/).map((line) => line.trim());
  assert.ok(lines.includes(".env"));
  assert.ok(!lines.some((line) => line === ".env*" || line === "*.example"));
});

test("package.json fija la versión mínima de Node", () => {
  const pkg = JSON.parse(read("package.json")) as { engines?: { node?: string } };
  assert.equal(pkg.engines?.node, ">=20");
});
