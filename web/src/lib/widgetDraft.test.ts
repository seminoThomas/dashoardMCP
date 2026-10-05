import { test } from "node:test";
import assert from "node:assert/strict";
import { addSource, emptyWidget, isSaveable, nextAlias, removeSource } from "./widgetDraft";
import type { RowSet } from "./rowSets";
import type { SourceSpec } from "./boardTypes";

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
