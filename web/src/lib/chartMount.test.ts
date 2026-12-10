import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldMountChart } from "./chartMount";

test("no monta el gráfico con la vista inactiva aunque haya resultado", () => {
  assert.equal(shouldMountChart({ active: false, phase: "ok", hasRun: true }), false);
});
test("monta con la vista activa y un resultado ok", () => {
  assert.equal(shouldMountChart({ active: true, phase: "ok", hasRun: true }), true);
});
test("no monta sin resultado o en otras fases", () => {
  assert.equal(shouldMountChart({ active: true, phase: "ok", hasRun: false }), false);
  for (const phase of ["idle", "loading", "error"] as const) assert.equal(shouldMountChart({ active: true, phase, hasRun: true }), false, phase);
});
