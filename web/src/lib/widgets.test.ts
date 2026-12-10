import { test } from "node:test";
import assert from "node:assert/strict";
import { WIDGETS, buildWidgetArgs, lastDays, roundedRange } from "./widgets";

test("lastDays devuelve un rango ISO de N días hacia atrás", () => {
  const r = lastDays(7, new Date("2026-09-30T12:00:00.000Z"));
  assert.equal(r.to, "2026-09-30T12:00:00.000Z");
  assert.equal(r.from, "2026-09-23T12:00:00.000Z");
});

test("buildWidgetArgs agrega from/to solo si el schema los declara", () => {
  const range = { from: "a", to: "b" };
  assert.deepEqual(buildWidgetArgs({ properties: { from: {}, to: {} } }, range), { from: "a", to: "b" });
  assert.deepEqual(buildWidgetArgs({ properties: { hours: {} } }, range), {});
  assert.deepEqual(buildWidgetArgs(undefined, range), {});
});

test("buildWidgetArgs mezcla los inputs extra no vacíos", () => {
  const args = buildWidgetArgs({ properties: { workflow_id: {} } }, { from: "a", to: "b" }, { workflow_id: " wf1 ", otro: "" });
  assert.deepEqual(args, { workflow_id: "wf1" });
});

test("todos los widgets apuntan a tools de lectura con id único", () => {
  assert.equal(new Set(WIDGETS.map((w) => w.id)).size, WIDGETS.length);
  for (const w of WIDGETS) assert.match(w.tool, /^[a-z]+__[a-z_]+$/);
});

test("roundedRange: misma hora produce el mismo rango", () => {
  const r1 = roundedRange(7, new Date("2026-10-02T15:04:05.123Z"));
  const r2 = roundedRange(7, new Date("2026-10-02T15:59:59.000Z"));
  assert.deepEqual(r1, { from: "2026-09-25T16:00:00.000Z", to: "2026-10-02T16:00:00.000Z" });
  assert.deepEqual(r2, r1);
});

test("roundedRange: en punto exacto to = now", () => {
  assert.deepEqual(roundedRange(1, new Date("2026-10-02T16:00:00.000Z")), { from: "2026-10-01T16:00:00.000Z", to: "2026-10-02T16:00:00.000Z" });
});
