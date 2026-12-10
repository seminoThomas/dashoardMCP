import { test } from "node:test";
import assert from "node:assert/strict";
import { addSource, defaultKeyFor, emptyWidget, isSaveable, keyColumnsFor, nextAlias, removeMeasure, removeSource, setMeasure } from "./widgetDraft";
import type { Column, RowSet } from "./rowSets";
import type { SourceSpec } from "./boardTypes";

const col = (path: string, over: Partial<Column> = {}): Column => ({ path, name: path.split(".").pop()!, label: path, role: "measure", additive: true, numericString: false, pii: false, ...over });

const src = (alias: string, measures: { path: string; agg: "sum" }[] = [{ path: "x", agg: "sum" }]): SourceSpec => ({ alias, tool: "t__t", args: {}, rowSet: "data", measures }) as unknown as SourceSpec;
const rs = (over: Partial<RowSet> = {}): RowSet => ({ id: "r", label: "R", path: "data.items", kind: "array", columns: [], ...over });

test("emptyWidget", () => {
  assert.deepEqual(emptyWidget(), { title: "Nuevo widget", chart: "bar", range: { kind: "relative", days: 7 }, key: { kind: "time", grain: "day" }, sources: [], layout: { order: 0, span: 1 } });
});

test("nextAlias", () => {
  const a = src("a"), b = src("b"), c = src("c");
  assert.equal(nextAlias([a, b]), "c");
  assert.equal(nextAlias([a, c]), "b");
  assert.equal(nextAlias(Array.from("abcdef").map((x) => src(x))), null);
});

test("addSource agrega y respeta el máximo", () => {
  const w = emptyWidget();
  const w1 = addSource(w, { tool: "t__t", rowSet: rs() });
  assert.deepEqual(w1.sources[0], { alias: "a", tool: "t__t", args: {}, rowSet: "data.items", measures: [] });
  const w6 = { ...w, sources: Array.from("abcdef").map((x) => src(x)) };
  assert.equal(addSource(w6, { tool: "t__t", rowSet: rs() }), w6);
});

test("removeSource", () => {
  const w = { ...emptyWidget(), sources: [src("a"), src("b")] };
  const r = removeSource(w, "b");
  assert.deepEqual(r.sources.map((s) => s.alias), ["a"]);
});

test("isSaveable", () => {
  assert.equal(isSaveable({ ...emptyWidget(), title: "X", sources: [src("a")] }), true);
  assert.equal(isSaveable({ ...emptyWidget(), title: "X", sources: [src("a", [])] }), false);
  assert.equal(isSaveable({ ...emptyWidget(), title: "  ", sources: [src("a")] }), false);
  assert.equal(isSaveable({ ...emptyWidget(), title: "X", sources: [] }), false);
});

test("setMeasure elige agregación permitida y edita sin duplicar", () => {
  const s = src("a", []);
  const pct = col("tasa_pct", { unit: "pct", additive: false, agg: "avg" });
  assert.equal(setMeasure(s, pct).measures[0].agg, "avg");
  assert.equal(setMeasure(s, pct, "sum").measures[0].agg, "avg");
  const mxn = col("monto", { unit: "mxn" });
  assert.equal(setMeasure(s, mxn).measures[0].agg, "sum");
  const once = setMeasure(s, mxn, "avg");
  const twice = setMeasure(once, mxn, "max");
  assert.equal(twice.measures.length, 1);
  assert.equal(twice.measures[0].agg, "max");
});

test("setMeasure con '*' y dimensiones", () => {
  const s = src("a", []);
  assert.deepEqual(setMeasure(s, col("*"), "count").measures[0], { path: "*", agg: "count" });
  const dim = col("intencion", { role: "dimension" });
  assert.equal(setMeasure(s, dim, "count_distinct").measures[0].agg, "count_distinct");
  assert.equal(setMeasure(s, dim).measures[0].agg, "count");
});

test("removeMeasure", () => {
  const s = src("a", [{ path: "x", agg: "sum" }, { path: "y", agg: "sum" }]);
  assert.deepEqual(removeMeasure(s, "x").measures.map((m) => m.path), ["y"]);
});

test("defaultKeyFor respeta pii y grano", () => {
  const mapTime = rs({ kind: "map", keyColumn: col("dia", { role: "time", grain: "day" }) });
  assert.deepEqual(defaultKeyFor(mapTime), { kind: "time", grain: "day" });
  const arrTime = rs({ columns: [col("inicio", { role: "time" })] });
  assert.deepEqual(defaultKeyFor(arrTime), { kind: "time", grain: "day" });
  const arrDim = rs({ columns: [col("etapa", { role: "dimension" })] });
  assert.deepEqual(defaultKeyFor(arrDim), { kind: "dimension", by: "etapa" });
  assert.equal(defaultKeyFor(rs({ columns: [col("telefono", { role: "dimension", pii: true })] })), null);
  assert.equal(defaultKeyFor(rs()), null);
});

test("keyColumnsFor incluye keyColumn y excluye pii en dimensiones", () => {
  const map = rs({ kind: "map", keyColumn: col("dia", { role: "time", grain: "day" }), columns: [col("inicio", { role: "time" })] });
  assert.deepEqual(keyColumnsFor(map, "time").map((c) => c.path), ["dia", "inicio"]);
  const arr = rs({ columns: [col("etapa", { role: "dimension" }), col("telefono", { role: "dimension", pii: true })] });
  assert.deepEqual(keyColumnsFor(arr, "dimension").map((c) => c.path), ["etapa"]);
});
