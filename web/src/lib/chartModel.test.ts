import { test } from "node:test";
import assert from "node:assert/strict";
import { buildChartModel, seriesKey, uniqueSeriesKey } from "./chartModel";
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

const dimrows = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `c${i}`, values: { s: n - i } }));

test("torta agrupa en Otros (serie aditiva)", () => {
  const t = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows: dimrows(12), series: [ser("s")] });
  const m = buildChartModel(t, "pie");
  assert.equal(m.kind, "pie");
  if (m.kind === "pie") {
    assert.equal(m.data.length, 8);
    assert.equal(m.data.at(-1)!.name, "Otros");
    const rest = m.data.at(-1)!.value;
    assert.equal(rest, 5 + 4 + 3 + 2 + 1);
    const w = m.warnings.find((x) => x.code === "others_grouped")!;
    assert.equal(w.severity, "info");
    assert.equal(w.message, 'Se agruparon 5 categorías menores en "Otros".');
  }
});

test("torta ignora null/0/negativos y ordena desc; unit de la 1.ª serie", () => {
  const t = jt({
    keyKind: "dimension", keyLabel: "x", grain: undefined,
    rows: [{ key: "a", values: { s: 5 } }, { key: "b", values: { s: null } }, { key: "c", values: { s: 0 } }, { key: "d", values: { s: 3 } }, { key: "e", values: { s: -1 } }],
    series: [ser("s", { unit: "count" })],
  });
  const m = buildChartModel(t, "pie");
  if (m.kind === "pie") {
    assert.deepEqual(m.data, [{ name: "a", value: 5 }, { name: "d", value: 3 }]);
    assert.equal(m.unit, "count");
  }
  const empty = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows: [{ key: "a", values: { s: null } }], series: [ser("s")] });
  assert.deepEqual(buildChartModel(empty, "pie").kind, "empty");
});

test("torta con 2 series avisa y usa la primera", () => {
  const t = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows: [{ key: "a", values: { s: 5, t: 9 } }], series: [ser("s"), ser("t")] });
  const m = buildChartModel(t, "pie");
  if (m.kind === "pie") {
    assert.deepEqual(m.data, [{ name: "a", value: 5 }]);
    assert.equal(m.warnings.find((x) => x.code === "pie_first_series_only")!.message, "La torta solo usa la primera serie.");
  }
});

test("R-37: torta no aditiva no suma Otros y usa truncated_keys", () => {
  const t = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows: dimrows(12), series: [ser("s", { additive: false })] });
  const m = buildChartModel(t, "pie");
  if (m.kind === "pie") {
    assert.equal(m.data.length, 8);
    assert.ok(!m.data.some((d) => d.name === "Otros"));
    assert.equal(m.warnings.find((x) => x.code === "truncated_keys")!.severity, "warn");
    assert.equal(m.warnings.find((x) => x.code === "truncated_keys")!.message, "Se muestran las primeras 8 de 12 categorías.");
  }
});

test("maxPieSlices configurable", () => {
  const t = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows: dimrows(5), series: [ser("s")] });
  const m = buildChartModel(t, "pie", { maxPieSlices: 3 });
  if (m.kind === "pie") assert.equal(m.data.length, 3);
});

test("tabla recorta a maxTableRows con nulls intactos", () => {
  const rows = Array.from({ length: 600 }, (_, i) => ({ key: `c${i}`, values: { s: i % 2 === 0 ? null : i } }));
  const t = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows, series: [ser("s", { unit: "count" })] });
  const m = buildChartModel(t, "table");
  if (m.kind === "table") {
    assert.equal(m.rows.length, 500);
    assert.equal(m.truncated, true);
    assert.deepEqual(m.columns[0], { key: "x", label: "x" });
    assert.equal(m.columns[1].key, "s");
    assert.equal(m.rows[0].s, null);
    assert.equal(m.rows[1].s, 1);
  }
  const small = jt({ keyKind: "dimension", keyLabel: "x", grain: undefined, rows: dimrows(10), series: [ser("s")] });
  const ms = buildChartModel(small, "table");
  if (ms.kind === "table") assert.equal(ms.truncated, false);
});

test("seriesKey colisiona entre a.b y a_b; uniqueSeriesKey las separa", () => {
  assert.equal(seriesKey("s", "a.b"), seriesKey("s", "a_b"));       // el defecto: misma clave
  const used = new Set<string>();
  const k1 = uniqueSeriesKey("s", "a.b", used);
  const k2 = uniqueSeriesKey("s", "a_b", used);
  const k3 = uniqueSeriesKey("s", "a.b", used);
  assert.equal(k1, "s__a_b");                                         // sin colisión no cambia la forma de la clave
  assert.equal(new Set([k1, k2, k3]).size, 3);
  assert.ok(used.has(k1) && used.has(k2) && used.has(k3));
});

test("uniqueSeriesKey: el sufijo tampoco choca con una clave natural existente", () => {
  const used = new Set<string>(["s__a_b__2"]);
  const k1 = uniqueSeriesKey("s", "a.b", used);
  const k2 = uniqueSeriesKey("s", "a_b", used);
  assert.equal(new Set([k1, k2, "s__a_b__2"]).size, 3);
});
