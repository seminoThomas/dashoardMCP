import { test } from "node:test";
import assert from "node:assert/strict";
import { flattenRows, getByPath, toNumber, unpivotRows } from "./flatten";
import { extractRowSets, type Column, type RowSet } from "./rowSets";
import { handoffRateSchema } from "./pipelineFixtures";

const c = (path: string, over: Partial<Column> = {}): Column => ({ path, name: path.split(".").pop()!, label: path, role: "measure", additive: true, numericString: false, pii: false, ...over });
const rs = (over: Partial<RowSet> = {}): RowSet => ({ id: "r", label: "R", path: "data", kind: "array", columns: [], ...over });

test("mapa por_dia desordenado conserva el orden de entrada", () => {
  const rowSet = extractRowSets(handoffRateSchema).find((s) => s.id === "por_dia")!;
  const result = { data: { por_dia: { "2026-10-01": { sesiones: 20, tasa_pct: 15 }, "2026-09-29": { sesiones: 18, tasa_pct: 11.1 } } } };
  assert.deepEqual(flattenRows(result, rowSet), [
    { dia: "2026-10-01", sesiones: 20, tasa_pct: 15 },
    { dia: "2026-09-29", sesiones: 18, tasa_pct: 11.1 },
  ]);
});

test("array con objeto anidado usa paths punteados", () => {
  const rowSet = rs({ path: "data.por_agente", columns: [c("agente", { role: "dimension" }), c("duracion.p50_s"), c("duracion.p90_s")] });
  const result = { data: { por_agente: [{ agente: "A", duracion: { p50_s: 2.5, p90_s: 4 } }] } };
  assert.deepEqual(flattenRows(result, rowSet), [{ agente: "A", "duracion.p50_s": 2.5, "duracion.p90_s": 4 }]);
});

test("null se preserva", () => {
  const rowSet = rs({ path: "data.items", columns: [c("intencion", { role: "dimension" }), c("periodo", { role: "time" }), c("count", { unit: "count" })] });
  const result = { data: { items: [{ intencion: null, periodo: null, count: 3 }] } };
  assert.deepEqual(flattenRows(result, rowSet), [{ intencion: null, periodo: null, count: 3 }]);
});

test("mapa de escalares usa keyColumn + valor", () => {
  const rowSet = extractRowSets(handoffRateSchema).find((s) => s.id === "motivos")!;
  assert.deepEqual(flattenRows({ data: { motivos_de_derivacion: { DECISION_DEL_BOT: 18 } } }, rowSet), [{ motivo: "DECISION_DEL_BOT", valor: 18 }]);
});

test("nodo faltante / vacío / equivocado → []", () => {
  const rowSet = rs({ path: "data.items", columns: [c("x")] });
  for (const result of [{ data: {} }, { data: null }, {}, { data: { items: "x" } }]) assert.deepEqual(flattenRows(result, rowSet), [], JSON.stringify(result));
});

test("record: una fila con columnas con rol (nota se omite)", () => {
  const rowSet = rs({ kind: "record", path: "data", columns: [c("sesiones_totales", { unit: "count" }), c("leads_identificados", { unit: "count" }), c("nota", { role: null })] });
  const result = { data: { sesiones_totales: 100, leads_identificados: 40, nota: "x" } };
  assert.deepEqual(flattenRows(result, rowSet), [{ sesiones_totales: 100, leads_identificados: 40 }]);
});

test("elementos no-objeto en un array se saltan", () => {
  const rowSet = rs({ path: "data.items", columns: [c("x")] });
  assert.deepEqual(flattenRows({ data: { items: [1, null, { x: 2 }, "s"] } }, rowSet), [{ x: 2 }]);
});

test("getByPath", () => {
  assert.deepEqual(getByPath({ data: { por_dia: { a: 1 } } }, "data.por_dia"), { a: 1 });
  assert.equal(getByPath({}, "data.por_dia"), undefined);
});

test("toNumber", () => {
  assert.equal(toNumber("12.5"), 12.5);
  assert.equal(toNumber(" 25 "), 25);
  assert.equal(toNumber(""), null);
  assert.equal(toNumber("abc"), null);
  assert.equal(toNumber("1,5"), null);
  assert.equal(toNumber(NaN), null);
  assert.equal(toNumber(Infinity), null);
  assert.equal(toNumber(null), null);
  assert.equal(toNumber(7), 7);
});

test("numericString convierte montos string y null", () => {
  const rowSet = rs({ path: "data.items", columns: [c("amount", { unit: "mxn", numericString: true })] });
  const result = { data: { items: [{ amount: "1234.50" }, { amount: "abc" }, { amount: null }] } };
  assert.deepEqual(flattenRows(result, rowSet), [{ amount: 1234.5 }, { amount: null }, { amount: null }]);
});

test("unpivotRows despivota un record", () => {
  const cols = [c("sesiones_totales", { unit: "count", label: "Sesiones totales" }), c("leads_identificados", { unit: "count", label: "Leads identificados" }), c("tasa_lead_a_registro_pct", { unit: "pct", label: "Tasa" })];
  const row = { sesiones_totales: 100, leads_identificados: 40, tasa_lead_a_registro_pct: "50" };
  assert.deepEqual(unpivotRows(row, cols, ["sesiones_totales", "leads_identificados"]), [
    { metrica: "Sesiones totales", valor: 100, unidad: "count" },
    { metrica: "Leads identificados", valor: 40, unidad: "count" },
  ]);
  assert.deepEqual(unpivotRows(row, cols, ["inexistente"]), [{ metrica: "Inexistente", valor: null, unidad: null }]);
  assert.deepEqual(unpivotRows(row, cols, ["tasa_lead_a_registro_pct"]), [{ metrica: "Tasa", valor: 50, unidad: "pct" }]);
});
