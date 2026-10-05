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
