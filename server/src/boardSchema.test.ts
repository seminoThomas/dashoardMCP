import { test } from "node:test";
import assert from "node:assert/strict";
import { keySchema, measureSpecSchema, sourceSpecSchema } from "./boardSchema.js";

const baseSource = { alias: "a", tool: "obs__errors_list", rowSet: "data.errores", measures: [{ path: "x", agg: "count" }] };
const src = (over: Record<string, unknown> = {}) => ({ ...baseSource, ...over });

test('"*" solo se puede usar con agg "count"', () => {
  const bad = measureSpecSchema.safeParse({ path: "*", agg: "sum" });
  assert.equal(bad.success, false);
  if (!bad.success) assert.ok(bad.error.issues.some((i) => i.message === '"*" solo se puede usar con agg "count"'));
  assert.equal(measureSpecSchema.safeParse({ path: "*", agg: "count" }).success, true);
});

test("args no puede incluir from/to", () => {
  const msg = "args no puede incluir from/to: el rango lo define el widget";
  for (const args of [{ from: "2026-10-01T00:00:00Z" }, { to: "2026-10-02T00:00:00Z" }]) {
    const r = sourceSpecSchema.safeParse(src({ args }));
    assert.equal(r.success, false, JSON.stringify(args));
    if (!r.success) assert.ok(r.error.issues.some((i) => i.message === msg));
  }
});

test("args que supera el máximo de bytes falla", () => {
  const r = sourceSpecSchema.safeParse(src({ args: { q: "x".repeat(5000) } }));
  assert.equal(r.success, false);
  if (!r.success) {
    const m = r.error.issues.map((i) => i.message).join(" ");
    assert.ok(m.includes("args") && m.includes("4096"), m);
  }
});

test("rowSet: solo rutas data[.clave]", () => {
  for (const rowSet of ["data", "data.por_dia"]) assert.equal(sourceSpecSchema.safeParse(src({ rowSet })).success, true, rowSet);
  for (const rowSet of ["items", "data.por_agente[].ultimas", "data."]) assert.equal(sourceSpecSchema.safeParse(src({ rowSet })).success, false, rowSet);
});

test("alias y tool con formato", () => {
  for (const alias of ["a", "fuente_1"]) assert.equal(sourceSpecSchema.safeParse(src({ alias })).success, true, alias);
  for (const alias of ["A", "1a", "a".repeat(13)]) assert.equal(sourceSpecSchema.safeParse(src({ alias })).success, false, alias);
  assert.equal(sourceSpecSchema.safeParse(src({ tool: "obs__errors_list" })).success, true);
  assert.equal(sourceSpecSchema.safeParse(src({ tool: "errors_list" })).success, false);
});

test("medidas: repetida, 0 y 13", () => {
  const rep = sourceSpecSchema.safeParse(src({ measures: [{ path: "tasa_pct", agg: "sum" }, { path: "tasa_pct", agg: "avg" }] }));
  assert.equal(rep.success, false);
  if (!rep.success) assert.ok(rep.error.issues.some((i) => i.message === "medida repetida: tasa_pct"));
  assert.equal(sourceSpecSchema.safeParse(src({ measures: [] })).success, false);
  assert.equal(sourceSpecSchema.safeParse(src({ measures: Array.from({ length: 13 }, (_, i) => ({ path: `m${i}`, agg: "count" })) })).success, false);
});

test("args ausente usa default {}", () => {
  const r = sourceSpecSchema.safeParse({ alias: "a", tool: "obs__errors_list", rowSet: "data.errores", measures: [{ path: "x", agg: "count" }] });
  assert.equal(r.success, true);
  if (r.success) assert.deepEqual(r.data.args, {});
});

test("keySchema discriminated union", () => {
  assert.equal(keySchema.safeParse({ kind: "time", grain: "day" }).success, true);
  assert.equal(keySchema.safeParse({ kind: "dimension", by: "intencion" }).success, true);
  assert.equal(keySchema.safeParse({ kind: "time", grain: "month" }).success, false);
  assert.equal(keySchema.safeParse({ kind: "dimension", by: "" }).success, false);
});
