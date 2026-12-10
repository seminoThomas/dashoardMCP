import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateValues, aggregateRows, resolveAgg } from "./aggregate";
import type { Column } from "./rowSets";

const col = (over: Partial<Column> = {}): Column => ({
  path: "x", name: "x", label: "X", role: "measure", additive: true, numericString: false, pii: false, ...over,
});

test("aggregateValues ignora strings/null para sum/avg y cuenta números para count", () => {
  const v = [10, null, 20, "x", undefined];
  assert.equal(aggregateValues(v, "sum"), 30);
  assert.equal(aggregateValues(v, "avg"), 15);
  assert.equal(aggregateValues(v, "count"), 2);
});

test("todo nulo → null (no 0) salvo count", () => {
  const v = [null, undefined];
  for (const a of ["sum", "avg", "min", "max"] as const) assert.equal(aggregateValues(v, a), null, a);
  assert.equal(aggregateValues(v, "count"), 0);
});

test("count_distinct y min/max", () => {
  assert.equal(aggregateValues(["a", "b", "a", null], "count_distinct"), 2);
  assert.equal(aggregateValues([3, 1, 2], "min"), 1);
  assert.equal(aggregateValues([3, 1, 2], "max"), 3);
});

test("resolveAgg no suma no aditivas", () => {
  assert.deepEqual(resolveAgg(col({ unit: "pct", additive: false }), "sum"), { agg: "avg", warning: "non_additive_agg" });
  assert.deepEqual(resolveAgg(col({ additive: true }), "sum"), { agg: "sum" });
  assert.deepEqual(resolveAgg(undefined, "sum"), { agg: "sum" });
});

test("aggregateRows agrupa, descarta sin llave y marca multi", () => {
  const rows = [{ d: "x", n: 1 }, { d: "x", n: 2 }, { d: null, n: 9 }];
  const r = aggregateRows(rows, (row) => (row.d as string | null), [{ path: "n", agg: "sum" }]);
  assert.deepEqual(r.keys, ["x"]);
  assert.deepEqual(r.values.get("x"), { n: 3 });
  assert.equal(r.dropped, 1);
  assert.equal(r.multi.n, true);
});

test("aggregateRows: '*' cuenta filas del grupo", () => {
  const rows = [{ d: "a" }, { d: "a" }, { d: "a" }];
  const r = aggregateRows(rows, (row) => row.d as string, [{ path: "*", agg: "count" }]);
  assert.equal(r.values.get("a")!["*"], 3);
});

test("aggregateRows: orden de primera aparición y todo-null → null", () => {
  const rows = [{ d: "b", n: null }, { d: "a", n: 5 }];
  const r = aggregateRows(rows, (row) => row.d as string, [{ path: "n", agg: "sum" }]);
  assert.deepEqual(r.keys, ["b", "a"]);
  assert.equal(r.values.get("b")!.n, null);
});

test("aggregateRows: count de strings cuenta no nulos", () => {
  const rows = [{ d: "x", s: "a" }, { d: "x", s: null }, { d: "x", s: "b" }];
  const r = aggregateRows(rows, (row) => row.d as string, [{ path: "s", agg: "count" }]);
  assert.equal(r.values.get("x")!.s, 2);
});

test("aggregateRows: grupo de 1 fila no marca multi", () => {
  const rows = [{ d: "a", n: 1 }];
  const r = aggregateRows(rows, () => "a", [{ path: "n", agg: "sum" }]);
  assert.ok(!r.multi.n);
});
