import { test } from "node:test";
import assert from "node:assert/strict";
import { outerJoin, type JoinInput } from "./join";

type Entry = [string, Record<string, number | null>];
function inp(alias: string, entries: Entry[], over: Partial<JoinInput> = {}): JoinInput {
  const values = new Map(entries);
  const paths = [...new Set(entries.flatMap(([, v]) => Object.keys(v)))];
  const series = paths.map((p) => ({ key: `${alias}__${p}`, alias, path: p, label: p, additive: true }));
  return { alias, hasKey: true, keys: entries.map(([k]) => k), values, series, partial: false, ...over };
}
const opts = (over: Record<string, unknown> = {}) => ({ keyKind: "time" as const, keyLabel: "día", grain: "day" as const, ...over });

test("join de 3 fuentes con huecos: null donde falta, nunca 0", () => {
  const A = inp("a", [["2026-10-01", { v: 10 }], ["2026-10-02", { v: 20 }]]);
  const B = inp("b", [["2026-10-02", { v: 5 }], ["2026-10-03", { v: 6 }]]);
  const C = inp("c", [["2026-10-03", { v: 7 }]]);
  const t = outerJoin([A, B, C], opts());
  assert.deepEqual(t.rows.map((r) => r.key), ["2026-10-01", "2026-10-02", "2026-10-03"]);
  assert.equal(t.rows[0].values["b__v"], null);
  assert.equal(t.rows[0].values["c__v"], null);
  assert.equal(t.rows[2].values["a__v"], null);
});

test("un 0 real se conserva", () => {
  const A = inp("a", [["k", { v: 0 }]]);
  assert.equal(outerJoin([A], { keyKind: "dimension", keyLabel: "x" }).rows[0].values["a__v"], 0);
});

test("relleno de buckets intermedios", () => {
  const A = inp("a", [["2026-10-01", { v: 1 }], ["2026-10-04", { v: 4 }]]);
  const t = outerJoin([A], opts());
  assert.deepEqual(t.rows.map((r) => r.key), ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"]);
  assert.equal(t.rows[1].values["a__v"], null);
});

test("rango enorme no rellena y avisa", () => {
  const A = inp("a", [["2020-01-01", { v: 1 }], ["2026-10-01", { v: 2 }]]);
  const t = outerJoin([A], opts());
  assert.equal(t.rows.length, 2);
  assert.ok(t.warnings.some((w) => w.code === "bucket_span_too_large" && w.severity === "info" && w.message === "El rango tiene demasiados intervalos: se omitió el relleno de huecos"));
});

test("fillGaps:false no rellena", () => {
  const A = inp("a", [["2026-10-01", { v: 1 }], ["2026-10-04", { v: 4 }]]);
  assert.equal(outerJoin([A], opts({ fillGaps: false })).rows.length, 2);
});

test("orden de dimensiones por total desc, nulls al final y desempate localeCompare", () => {
  const A = inp("a", [["SERVICIO", { v: 70 }], ["FAQ", { v: 30 }], ["CIERRE", { v: 90 }]]);
  assert.deepEqual(outerJoin([A], { keyKind: "dimension", keyLabel: "intención" }).rows.map((r) => r.key), ["CIERRE", "SERVICIO", "FAQ"]);
  const B = inp("b", [["b", { v: null }], ["a", { v: 5 }], ["c", { v: null }]]);
  assert.deepEqual(outerJoin([B], { keyKind: "dimension", keyLabel: "x" }).rows.map((r) => r.key), ["a", "b", "c"]);
  const C = inp("c", [["b", { v: 5 }], ["a", { v: 5 }]]);
  assert.deepEqual(outerJoin([C], { keyKind: "dimension", keyLabel: "x" }).rows.map((r) => r.key), ["a", "b"]);
});

test("inputs vacío", () => {
  const t = outerJoin([], opts());
  assert.deepEqual(t.rows, []);
  assert.deepEqual(t.series, []);
  assert.deepEqual(t.warnings, []);
});

test("tiempo ordena ascendente aunque lleguen desordenadas", () => {
  const A = inp("a", [["2026-10-03", { v: 3 }], ["2026-10-01", { v: 1 }]]);
  assert.deepEqual(outerJoin([A], opts()).rows.map((r) => r.key), ["2026-10-01", "2026-10-02", "2026-10-03"]);
});

test("hasKey:false no aporta llaves y sus series van null", () => {
  const A = inp("a", [["2026-10-01", { v: 1 }]]);
  const B = inp("b", [], { hasKey: false, series: [{ key: "b__v", alias: "b", path: "v", label: "v", additive: true }] });
  const t = outerJoin([A, B], opts());
  assert.deepEqual(t.rows.map((r) => r.key), ["2026-10-01"]);
  assert.equal(t.rows[0].values["b__v"], null);
});

const ser = (alias: string, path: string, over: Record<string, unknown> = {}) => ({ key: `${alias}__${path}`, alias, path, label: path, additive: true, ...over });

test("source_no_dimension con texto exacto", () => {
  const A = inp("a", [["x", { v: 1 }]]);
  const B = inp("b", [], { hasKey: false, series: [ser("b", "v")] });
  const w = outerJoin([A, B], { keyKind: "dimension", keyLabel: "día" }).warnings.find((x) => x.code === "source_no_dimension")!;
  assert.equal(w.severity, "warn");
  assert.equal(w.source, "b");
  assert.equal(w.message, 'La fuente b no tiene la dimensión "día": no aporta datos al cruce.');
});

test("partial_sample con texto exacto", () => {
  const A = inp("a", [["x", { v: 1 }]], { partial: true });
  const w = outerJoin([A], { keyKind: "dimension", keyLabel: "x" }).warnings.find((x) => x.code === "partial_sample")!;
  assert.equal(w.severity, "warn");
  assert.equal(w.source, "a");
  assert.equal(w.message, "La fuente a devolvió una muestra parcial: los números pueden estar incompletos.");
});

test("no_overlap en dimensión y tiempo; intersección de todas; una sola no avisa", () => {
  const A = inp("a", [["x", { v: 1 }]]);
  const B = inp("b", [["y", { v: 1 }]]);
  const t = outerJoin([A, B], { keyKind: "dimension", keyLabel: "categoría" });
  assert.equal(t.rows.length, 2);
  assert.equal(t.warnings.find((w) => w.code === "no_overlap")!.message, "Las fuentes no tienen ninguna categoría en común.");
  const tA = inp("a", [["2026-10-01", { v: 1 }]]);
  const tB = inp("b", [["2026-10-05", { v: 1 }]]);
  assert.equal(outerJoin([tA, tB], opts()).warnings.find((w) => w.code === "no_overlap")!.message, "Las fuentes no tienen ningún intervalo en común.");
  const A2 = inp("a", [["x", { v: 1 }]]), B2 = inp("b", [["x", { v: 2 }]]), C2 = inp("c", [["y", { v: 3 }]]);
  assert.ok(outerJoin([A2, B2, C2], { keyKind: "dimension", keyLabel: "x" }).warnings.some((w) => w.code === "no_overlap"));
  assert.ok(!outerJoin([A2], { keyKind: "dimension", keyLabel: "x" }).warnings.some((w) => w.code === "no_overlap"));
});

test("tz_mismatch", () => {
  const A = inp("a", [["2026-10-01", { v: 1 }]], { tz: "cdmx" });
  const B = inp("b", [["2026-10-01", { v: 1 }]], { tz: "utc" });
  assert.ok(outerJoin([A, B], opts()).warnings.some((w) => w.code === "tz_mismatch" && w.severity === "warn"));
  const C = inp("c", [["2026-10-01", { v: 1 }]]);
  assert.ok(!outerJoin([A, C], opts()).warnings.some((w) => w.code === "tz_mismatch"));
  assert.ok(!outerJoin([A, C], { keyKind: "dimension", keyLabel: "x" }).warnings.some((w) => w.code === "tz_mismatch"));
});

test("mixed_units: 2 info, 3 warn, sin unidad no cuenta", () => {
  const A = inp("a", [["x", { v: 1 }]], { series: [ser("a", "v", { unit: "pct" })] });
  const B = inp("b", [["x", { v: 2 }]], { series: [ser("b", "v", { unit: "count" })] });
  const w2 = outerJoin([A, B], { keyKind: "dimension", keyLabel: "x" }).warnings.find((w) => w.code === "mixed_units")!;
  assert.equal(w2.severity, "info");
  assert.equal(w2.message, "Las series usan unidades distintas (pct y count): se dibujan en ejes separados.");
  const C = inp("c", [["x", { v: 3 }]], { series: [ser("c", "v", { unit: "ms" })] });
  const w3 = outerJoin([A, B, C], { keyKind: "dimension", keyLabel: "x" }).warnings.find((w) => w.code === "mixed_units")!;
  assert.equal(w3.severity, "warn");
  assert.equal(w3.message, "Hay más de dos unidades distintas (pct, count, ms): solo se dibujan dos ejes.");
  const D = inp("d", [["x", { v: 4 }]], { series: [ser("d", "v")] });
  assert.equal(outerJoin([A, D], { keyKind: "dimension", keyLabel: "x" }).warnings.filter((w) => w.code === "mixed_units").length, 0);
});

test("approx_agg", () => {
  const A = inp("a", [["x", { v: 1 }]], { series: [ser("a", "v", { label: "Tasa", additive: false, approx: true })] });
  const w = outerJoin([A], { keyKind: "dimension", keyLabel: "x" }).warnings.find((x) => x.code === "approx_agg")!;
  assert.equal(w.severity, "info");
  assert.equal(w.source, "a");
  assert.equal(w.message, 'La serie "Tasa" es un promedio simple de tasas/percentiles: es aproximada.');
});

test("orden: warn antes que info", () => {
  const A = inp("a", [["x", { v: 1 }]], { partial: true, series: [ser("a", "v", { label: "Tasa", additive: false, approx: true })] });
  const ws = outerJoin([A], { keyKind: "dimension", keyLabel: "x" }).warnings;
  const iW = ws.findIndex((w) => w.severity === "warn");
  const iI = ws.findIndex((w) => w.severity === "info");
  assert.ok(iW >= 0 && iI > iW);
});
