import { test } from "node:test";
import assert from "node:assert/strict";
import { buildChartModel, seriesKey } from "./chartModel";
import type { JoinedTable } from "./join";

const ser = (key: string, over: Record<string, unknown> = {}) => ({ key, alias: over.alias as string ?? "a", path: "v", label: key, additive: true, ...over });
const jt = (over: Partial<JoinedTable> = {}): JoinedTable => ({ keyKind: "time", keyLabel: "día", grain: "day", rows: [], series: [], warnings: [], ...over });

test("línea con huecos conserva null", () => {
  const t = jt({
    rows: [{ key: "2026-10-01", values: { s: 10 } }, { key: "2026-10-02", values: { s: null } }, { key: "2026-10-03", values: { s: 30 } }],
    series: [ser("s")],
  });
  const m = buildChartModel(t, "line");
  assert.equal(m.kind, "cartesian");
  if (m.kind === "cartesian") {
    assert.equal(m.type, "line");
    assert.equal(m.data[1].s, null);
    assert.equal(m.data[0].x, "01/10");
  }
});

test("dimensión: x es la llave y chart bar", () => {
  const t = jt({ keyKind: "dimension", keyLabel: "intención", grain: undefined, rows: [{ key: "SERVICIO", values: { s: 1 } }], series: [ser("s")] });
  const m = buildChartModel(t, "bar");
  assert.equal(m.kind, "cartesian");
  if (m.kind === "cartesian") {
    assert.equal(m.data[0].x, "SERVICIO");
    assert.equal(m.type, "bar");
    assert.equal(m.xLabel, "intención");
  }
});

test("dos unidades → ejes separados; 3.ª también derecha", () => {
  const t = jt({
    keyKind: "dimension", keyLabel: "x", grain: undefined,
    rows: [{ key: "a", values: { p: 1, c: 2, m: 3 } }],
    series: [ser("p", { unit: "pct" }), ser("c", { unit: "count" }), ser("m", { unit: "ms", alias: "b" })],
  });
  const m = buildChartModel(t, "line");
  assert.equal(m.kind, "cartesian");
  if (m.kind === "cartesian") {
    assert.equal(m.series[0].axis, "left");
    assert.equal(m.series[1].axis, "right");
    assert.equal(m.series[2].axis, "right");
    assert.equal(m.axes.left.unit, "pct");
    assert.equal(m.axes.right?.unit, "count");
  }
  const t1 = jt({ keyKind: "dimension", keyLabel: "x", rows: [{ key: "a", values: { p: 1 } }], series: [ser("p", { unit: "pct" })] });
  const m1 = buildChartModel(t1, "line");
  if (m1.kind === "cartesian") assert.equal(m1.axes.right, undefined);
});

test("seriesKey reemplaza puntos", () => {
  assert.equal(seriesKey("a", "respuesta_por_mensaje.p50_s"), "a__respuesta_por_mensaje_p50_s");
});

test("vacío: no_rows antes que no_series", () => {
  assert.deepEqual(buildChartModel(jt(), "line"), { kind: "empty", reason: "no_rows", warnings: [] });
  const withRows = jt({ rows: [{ key: "x", values: {} }], series: [] });
  assert.deepEqual(buildChartModel(withRows, "line"), { kind: "empty", reason: "no_series", warnings: [] });
});

test("dimensión con más de maxCategories recorta y avisa", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ key: `c${i}`, values: { s: i } }));
  const t = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows, series: [ser("s")] });
  const m = buildChartModel(t, "line");
  assert.equal(m.kind, "cartesian");
  if (m.kind === "cartesian") {
    assert.equal(m.data.length, 30);
    assert.equal(m.warnings.at(-1)!.code, "truncated_keys");
    assert.equal(m.warnings.at(-1)!.severity, "warn");
    assert.equal(m.warnings.at(-1)!.message, "Se muestran las primeras 30 de 40 categorías.");
  }
});

test("warnings del join van primero", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ key: `c${i}`, values: { s: i } }));
  const t = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows, series: [ser("s")], warnings: [{ code: "no_overlap", severity: "warn", message: "x" }] });
  const m = buildChartModel(t, "line");
  if (m.kind === "cartesian") {
    assert.equal(m.warnings[0].code, "no_overlap");
    assert.equal(m.warnings[1].code, "truncated_keys");
  }
});
