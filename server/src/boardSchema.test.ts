import { test } from "node:test";
import assert from "node:assert/strict";
import { keySchema, measureSpecSchema, sourceSpecSchema, boardInputSchema, boardsFileSchema } from "./boardSchema.js";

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

const validSource = (alias: string) => ({ alias, tool: "obs__metrics_funnel", args: {}, rowSet: "data", measures: [{ path: "sesiones_totales", agg: "sum" }] });
const validWidget = (over: Record<string, unknown> = {}) => ({
  title: "W", chart: "line", range: { kind: "relative", days: 7 }, key: { kind: "time", grain: "day" },
  sources: [validSource("a")], layout: { order: 0, span: 1 }, ...over,
});

test("boardInputSchema: tablero mínimo y widget sin id", () => {
  assert.equal(boardInputSchema.safeParse({ name: "Operación", widgets: [] }).success, true);
  const r = boardInputSchema.safeParse({ name: "X", widgets: [validWidget({ sources: [validSource("a"), validSource("b")] })] });
  assert.equal(r.success, true);
  if (r.success) assert.equal(r.data.widgets[0].id, undefined);
});

test("widget con 7 fuentes falla en sources", () => {
  const sources = Array.from({ length: 7 }, (_, i) => validSource(`s${i}`));
  const r = boardInputSchema.safeParse({ name: "X", widgets: [validWidget({ sources })] });
  assert.equal(r.success, false);
  if (!r.success) assert.ok(r.error.issues.some((i) => i.path.slice(0, 3).join(".") === "widgets.0.sources"));
});

test("alias duplicado", () => {
  const r = boardInputSchema.safeParse({ name: "X", widgets: [validWidget({ sources: [validSource("a"), validSource("a")] })] });
  assert.equal(r.success, false);
  if (!r.success) assert.ok(r.error.issues.some((i) => i.message === "alias duplicado: a"));
});

test("name hace trim y vacío falla", () => {
  const ok = boardInputSchema.safeParse({ name: "  Op  ", widgets: [] });
  assert.equal(ok.success, true);
  if (ok.success) assert.equal(ok.data.name, "Op");
  const bad = boardInputSchema.safeParse({ name: "", widgets: [] });
  assert.equal(bad.success, false);
  if (!bad.success) assert.equal(bad.error.issues[0].path[0], "name");
});

test("chart inválido y 51 widgets", () => {
  assert.equal(boardInputSchema.safeParse({ name: "X", widgets: [validWidget({ chart: "area" })] }).success, false);
  assert.equal(boardInputSchema.safeParse({ name: "X", widgets: Array.from({ length: 51 }, () => validWidget()) }).success, false);
});

test("range days y layout span fuera de rango", () => {
  assert.equal(boardInputSchema.safeParse({ name: "X", widgets: [validWidget({ range: { kind: "relative", days: 0 } })] }).success, false);
  assert.equal(boardInputSchema.safeParse({ name: "X", widgets: [validWidget({ range: { kind: "relative", days: 91 } })] }).success, false);
  assert.equal(boardInputSchema.safeParse({ name: "X", widgets: [validWidget({ layout: { order: 0, span: 3 } })] }).success, false);
});

const withRange = (range: unknown) => boardInputSchema.safeParse({ name: "X", widgets: [validWidget({ range })] });

test("range absolute: válido, igual día y 90 días inclusive", () => {
  assert.equal(withRange({ kind: "absolute", from: "2026-10-01", to: "2026-10-07" }).success, true);
  assert.equal(withRange({ kind: "absolute", from: "2026-10-01", to: "2026-10-01" }).success, true);
  assert.equal(withRange({ kind: "absolute", from: "2026-07-01", to: "2026-09-28" }).success, true);
});

test("range absolute: fecha irreal, orden y ancho con mensajes en español", () => {
  const msgs = (r: unknown) => { const x = withRange(r); return x.success ? [] : x.error.issues.map((i) => i.message); };
  assert.equal(withRange({ kind: "absolute", from: "2026-02-31", to: "2026-03-05" }).success, false);
  assert.ok(msgs({ kind: "absolute", from: "2026-02-31", to: "2026-03-05" }).includes("La fecha «Desde» no es válida. Usá el formato AAAA-MM-DD."));
  assert.ok(msgs({ kind: "absolute", from: "2026-10-08", to: "2026-10-01" }).includes("La fecha «Desde» no puede ser posterior a «Hasta»."));
  assert.ok(msgs({ kind: "absolute", from: "2026-07-01", to: "2026-09-29" }).includes("El rango no puede superar 90 días."));
  assert.equal(withRange({ kind: "absolute", from: "2026-10-01" }).success, false);
  assert.equal(withRange({ kind: "absolute", from: "2026-10-01T00:00:00Z", to: "2026-10-02" }).success, false);
});

test("compat: boards guardados con relative siguen cargando", () => {
  const iso = "2026-10-01T00:00:00.000Z";
  const board = { id: "b_8f2a91c3", name: "Operación", version: 1, createdAt: iso, updatedAt: iso, widgets: [{ ...validWidget({ range: { kind: "relative", days: 30 } }), id: "w_91c3aa20" }] };
  const r = boardsFileSchema.safeParse({ schemaVersion: 1, boards: [board] });
  assert.equal(r.success, true);
  if (r.success) assert.deepEqual(r.data.boards[0].widgets[0].range, { kind: "relative", days: 30 });
  assert.equal(withRange({ kind: "relative", days: 7 }).success, true);
  assert.equal(withRange({ kind: "other", days: 7 }).success, false);
});

test("id de widget duplicado", () => {
  const w = () => validWidget({ id: "w_0000000a" });
  const r = boardInputSchema.safeParse({ name: "X", widgets: [w(), w()] });
  assert.equal(r.success, false);
  if (!r.success) assert.ok(r.error.issues.some((i) => i.message === "id de widget duplicado: w_0000000a"));
});

test("boardsFileSchema: versión, board completo y widget sin id", () => {
  assert.equal(boardsFileSchema.safeParse({ schemaVersion: 2, boards: [] }).success, false);
  assert.equal(boardsFileSchema.safeParse({ schemaVersion: 1, boards: [{ id: "x" }] }).success, false);
  const iso = "2026-10-01T00:00:00.000Z";
  const board = { id: "b_8f2a91c3", name: "Operación", version: 1, createdAt: iso, updatedAt: iso, widgets: [{ ...validWidget(), id: "w_91c3aa20" }] };
  assert.equal(boardsFileSchema.safeParse({ schemaVersion: 1, boards: [board] }).success, true);
  const withoutId = { ...board, widgets: [validWidget()] };
  assert.equal(boardsFileSchema.safeParse({ schemaVersion: 1, boards: [withoutId] }).success, false);
});
