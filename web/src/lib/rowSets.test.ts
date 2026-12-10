import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedAggs, contractState, extractPartialFlags, extractRowSets, readRequiresOneOf, resolveKeyColumn, type Column, type RowSet } from "./rowSets";
import { arrN, envSchema, handoffRateSchema, mapN, measureN, objN, opaqueSchema, recN, sessionsActiveSchema } from "./pipelineFixtures";
import { humanizeKey } from "./format";

test("array items: 1 row set, 3 columnas y PII", () => {
  const sets = extractRowSets(sessionsActiveSchema);
  assert.equal(sets.length, 1);
  assert.deepEqual({ id: sets[0].id, path: sets[0].path, kind: sets[0].kind }, { id: "items", path: "data.items", kind: "array" });
  assert.equal(sets[0].columns.length, 3);
  assert.equal(sets[0].columns.find((c) => c.name === "telefono")!.pii, true);
});

test("anyOf con null encuentra el row set de la rama", () => {
  const schema = envSchema({ anyOf: [{ type: "object", properties: { a: measureN("count") }, "x-rows": { id: "r", label: "R" } }, { type: "null" }] });
  const sets = extractRowSets(schema);
  assert.equal(sets.length, 1);
  assert.equal(sets[0].id, "r");
});

test("opaco y undefined → []", () => {
  assert.deepEqual(extractRowSets(opaqueSchema), []);
  assert.deepEqual(extractRowSets(undefined), []);
});

test("schema sin data → []", () => {
  assert.deepEqual(extractRowSets({ type: "object", properties: { ok: { type: "boolean" } } }), []);
});

test("columna anidada con path punteado", () => {
  const schema = envSchema(objN({ arr: arrN("x", "X", { respuesta_por_mensaje: objN({ p50_s: measureN("s", { "x-additive": false, "x-agg-default": "avg" }) }) }) }));
  const col = extractRowSets(schema)[0].columns.find((c) => c.path === "respuesta_por_mensaje.p50_s")!;
  assert.equal(col.name, "p50_s");
  assert.equal(col.unit, "s");
  assert.equal(col.additive, false);
  assert.equal(col.agg, "avg");
});

test("array dentro de la fila no es columna ni row set", () => {
  const ultimas = { anyOf: [{ type: "array", items: { type: "object", properties: {}, additionalProperties: {} } }, { type: "null" }] };
  const sets = extractRowSets(envSchema(objN({ arr: arrN("outer", "Outer", { ultimas }) })));
  assert.equal(sets.length, 1);
  assert.ok(!sets[0].columns.some((c) => c.name === "ultimas"));
});

test("leaf con x-flag no es columna", () => {
  const flag = { anyOf: [{ type: "boolean" }, { type: "null" }], "x-flag": "partial" };
  const sets = extractRowSets(envSchema(objN({ arr: arrN("i", "I", { parcial: flag, n: measureN("count") }) })));
  assert.ok(!sets[0].columns.some((c) => c.name === "parcial"));
  assert.ok(sets[0].columns.some((c) => c.name === "n"));
});

test("columna sin rol existe con role null; label humanizado; additive y numericString", () => {
  const sets = extractRowSets(handoffRateSchema);
  const resumen = sets.find((s) => s.id === "resumen")!;
  const nota = resumen.columns.find((c) => c.name === "nota")!;
  assert.equal(nota.role, null);
  const s = extractRowSets(envSchema(objN({ arr: arrN("i", "I", { m: measureN("count", { "x-numeric-string": true }) }) })))[0];
  assert.equal(s.columns[0].label, humanizeKey("m"));
  assert.equal(s.columns[0].additive, true);
  assert.equal(s.columns[0].numericString, true);
});

test("mapa con clave de tiempo", () => {
  const sets = extractRowSets(handoffRateSchema);
  const porDia = sets.find((s) => s.id === "por_dia")!;
  assert.equal(porDia.kind, "map");
  assert.equal(porDia.keyColumn!.role, "time");
  assert.equal(porDia.keyColumn!.grain, "day");
  assert.equal(porDia.keyColumn!.tz, "cdmx");
  const tasa = porDia.columns.find((c) => c.name === "tasa_pct")!;
  assert.equal(tasa.additive, false);
  assert.equal(tasa.unit, "pct");
  assert.equal(tasa.agg, "avg");
});

test("mapa de escalares usa 'valor' y respeta x-value-name", () => {
  const motivos = extractRowSets(handoffRateSchema).find((s) => s.id === "motivos")!;
  assert.deepEqual(motivos.columns.map((c) => ({ path: c.path, name: c.name, role: c.role, unit: c.unit })), [{ path: "valor", name: "valor", role: "measure", unit: "count" }]);
  const named = extractRowSets(envSchema(objN({ m: { ...mapN("m", "M", { name: "k", "x-role": "dimension" }, measureN("count")), "x-value-name": "n" } })))[0];
  assert.equal(named.columns[0].name, "n");
});

test("record con mapas anidados: solo columnas escalares en el record", () => {
  const sets = extractRowSets(handoffRateSchema);
  const resumen = sets.find((s) => s.id === "resumen")!;
  assert.equal(resumen.kind, "record");
  assert.equal(resumen.path, "data");
  assert.ok(resumen.columns.some((c) => c.name === "nota"));
  assert.ok(!resumen.columns.some((c) => c.name === "por_dia"));
  assert.deepEqual(sets.map((s) => s.id), ["resumen", "por_dia", "motivos"]);
  assert.equal(sets.find((s) => s.id === "por_dia")!.path, "data.por_dia");
  assert.equal(sets.find((s) => s.id === "motivos")!.path, "data.motivos_de_derivacion");
});

test("no se desciende dentro de un array buscando row sets", () => {
  const schema = envSchema(objN({ arr: arrN("outer", "Outer", { child: arrN("inner", "Inner", { x: measureN("count") }) }) }));
  assert.deepEqual(extractRowSets(schema).map((s) => s.id), ["outer"]);
});

test("id duplicado lanza", () => {
  const schema = envSchema(objN({ a: arrN("items", "A", { x: measureN("count") }), b: arrN("items", "B", { x: measureN("count") }) }));
  assert.throws(() => extractRowSets(schema), { message: "row set duplicado: items" });
});

test("profundidad > 6 no se extrae", () => {
  let inner: Record<string, unknown> = arrN("deep", "Deep", { x: measureN("count") });
  for (let i = 0; i < 7; i++) inner = objN({ [`n${i}`]: inner });
  assert.deepEqual(extractRowSets(envSchema(inner)), []);
});

test("contractState", () => {
  assert.deepEqual(contractState({ readOnly: false, outputSchema: { type: "object" } }), { buildable: false, reason: "write", message: "No es de solo lectura" });
  assert.deepEqual(contractState({ readOnly: true }), { buildable: false, reason: "no_contract", message: "Esta tool aún no declara contrato" });
  assert.deepEqual(contractState({ readOnly: true, outputSchema: opaqueSchema }), { buildable: false, reason: "opaque", message: "Sin contrato de datos todavía" });
  assert.deepEqual(contractState({ readOnly: true, outputSchema: envSchema(objN({})) }), { buildable: false, reason: "no_rowsets", message: "No expone filas para graficar" });
  assert.deepEqual(contractState({ readOnly: true, outputSchema: handoffRateSchema }), { buildable: true });
});

const c = (path: string, over: Partial<Column> = {}): Column => ({ path, name: path.split(".").pop()!, label: path, role: null, additive: true, numericString: false, pii: false, ...over });
const rs = (over: Partial<RowSet> = {}): RowSet => ({ id: "r", label: "R", path: "data", kind: "array", columns: [], ...over });

test("allowedAggs", () => {
  assert.deepEqual(allowedAggs(c("m", { role: "measure", additive: true })), ["sum", "avg", "min", "max", "count"]);
  assert.deepEqual(allowedAggs(c("m", { role: "measure", additive: false })), ["avg", "min", "max", "count"]);
  assert.deepEqual(allowedAggs(c("d", { role: "dimension" })), ["count", "count_distinct"]);
  assert.deepEqual(allowedAggs(c("t", { role: "time" })), ["count", "count_distinct"]);
  assert.deepEqual(allowedAggs(c("n", { role: null })), []);
});

test("extractPartialFlags con polaridades y orden", () => {
  const flag = (when?: unknown) => ({ anyOf: [{ type: "boolean" }, { type: "null" }], "x-flag": "partial", ...(when !== undefined ? { "x-partial-when": when } : {}) });
  const s = envSchema(recN("r", "R", {
    pagina_completa: { anyOf: [{ type: "boolean" }, { type: "null" }], "x-flag": "partial", "x-partial-when": false },
    next_cursor: { anyOf: [{ type: "string" }, { type: "null" }], "x-flag": "partial", "x-partial-when": "non-null" },
    muestra: objN({ parcial: flag() }),
  }));
  assert.deepEqual(extractPartialFlags(s), [
    { path: "pagina_completa", when: false },
    { path: "next_cursor", when: "non-null" },
    { path: "muestra.parcial", when: true },
  ]);
});

test("extractPartialFlags en arrays usa []", () => {
  const flag = { anyOf: [{ type: "boolean" }, { type: "null" }], "x-flag": "partial" };
  const s = envSchema(objN({ respuesta_por_mensaje: arrN("x", "X", { muestra: objN({ parcial: flag }) }) }));
  assert.deepEqual(extractPartialFlags(s), [{ path: "respuesta_por_mensaje[].muestra.parcial", when: true }]);
});

test("readRequiresOneOf", () => {
  assert.deepEqual(readRequiresOneOf({ type: "object", properties: {}, "x-requires-one-of": [["session_id", "phone"]] }), [["session_id", "phone"]]);
  assert.deepEqual(readRequiresOneOf({ type: "object", properties: {} }), []);
});

test("resolveKeyColumn", () => {
  const map = rs({ kind: "map", keyColumn: c("dia", { role: "time", grain: "day" }), columns: [] });
  assert.equal(resolveKeyColumn(map, "time", {}), map.keyColumn);
  const arr = rs({ columns: [c("a", { role: "dimension" }), c("inicio", { role: "time" })] });
  assert.equal(resolveKeyColumn(arr, "time", {})!.name, "inicio");
  assert.equal(resolveKeyColumn(arr, "time", { keyPath: "a" })!.name, "a");
  assert.equal(resolveKeyColumn(arr, "dimension", { by: "a" })!.name, "a");
  assert.equal(resolveKeyColumn(arr, "dimension", { by: "zzz" }), undefined);
});
