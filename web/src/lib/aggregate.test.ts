import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateValues, resolveAgg } from "./aggregate";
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
