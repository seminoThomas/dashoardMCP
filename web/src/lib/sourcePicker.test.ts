import { test } from "node:test";
import assert from "node:assert/strict";
import { groupTools, sourceChip } from "./sourcePicker";
import { handoffRateSchema, opaqueSchema, tool } from "./pipelineFixtures";
import type { ToolInfo } from "./types";

test("tool con contrato queda disponible agrupada por dominio", () => {
  const { available, unavailable } = groupTools([tool("obs__metrics_handoff_rate", handoffRateSchema)]);
  assert.deepEqual(available.map((g) => g.domain), ["obs"]);
  assert.equal(available[0].tools[0].name, "obs__metrics_handoff_rate");
  assert.deepEqual(unavailable, []);
});

test("opaca y MCP viejo quedan no disponibles", () => {
  const { unavailable } = groupTools([tool("x__opaca", opaqueSchema), tool("y__vieja", undefined)]);
  assert.ok(unavailable.some((u) => u.tool.name === "x__opaca" && u.message === "Sin contrato de datos todavía"));
  assert.ok(unavailable.some((u) => u.tool.name === "y__vieja" && u.message === "Esta tool aún no declara contrato"));
});

test("una tool nueva con contrato aparece sola", () => {
  const { available } = groupTools([tool("obs__nueva_metrica", handoffRateSchema)]);
  assert.equal(available[0].tools[0].name, "obs__nueva_metrica");
});

test("las escrituras nunca están disponibles", () => {
  const { available, unavailable } = groupTools([tool("crm__tickets_create", handoffRateSchema, { readOnly: false })]);
  assert.deepEqual(available, []);
  assert.equal(unavailable[0].message, "No es de solo lectura");
});

test("query filtra por nombre/descripción sin distinguir mayúsculas, en ambas listas", () => {
  const tools: ToolInfo[] = [
    tool("obs__metrics_handoff_rate", handoffRateSchema, { description: "Derivación" }),
    tool("obs__opaca", opaqueSchema, { description: "Otra" }),
  ];
  const { available, unavailable } = groupTools(tools, "HANDOFF");
  assert.deepEqual(available.flatMap((g) => g.tools.map((t) => t.name)), ["obs__metrics_handoff_rate"]);
  assert.deepEqual(unavailable, []);
  const segunda = groupTools(tools, "otra");
  assert.deepEqual(segunda.available, []);
  assert.deepEqual(segunda.unavailable.map((u) => u.tool.name), ["obs__opaca"]);
});

test("grupos traen la etiqueta amigable del dominio (con fallback)", () => {
  const { available } = groupTools([tool("crm__deals_list", handoffRateSchema), tool("nuevo__x", handoffRateSchema)]);
  const byDomain = Object.fromEntries(available.map((g) => [g.domain, g.label]));
  assert.deepEqual(byDomain, { crm: "CRM", nuevo: "Nuevo" });
});

test("query matchea por etiqueta amigable, dominio (crudo y amigable) y nombre técnico, sin acentos", () => {
  const tools = [tool("obs__metrics_handoff_rate", handoffRateSchema, { description: "x" }), tool("crm__deals_list", handoffRateSchema, { description: "y" })];
  const names = (q: string) => groupTools(tools, q).available.flatMap((g) => g.tools.map((t) => t.name));
  assert.deepEqual(names("derivacion a humano"), ["obs__metrics_handoff_rate"]);   // etiqueta, sin acento
  assert.deepEqual(names("Negocios"), ["crm__deals_list"]);
  assert.deepEqual(names("monitoreo"), ["obs__metrics_handoff_rate"]);              // etiqueta de dominio
  assert.deepEqual(names("crm"), ["crm__deals_list"]);                              // dominio crudo
  assert.deepEqual(names("deals_list"), ["crm__deals_list"]);                       // nombre técnico
});

test("title del MCP manda sobre el diccionario en la búsqueda", () => {
  const t = tool("crm__deals_list", handoffRateSchema, { title: "Oportunidades del mes" });
  assert.equal(groupTools([t], "oportunidades").available.length, 1);
});

test("orden estable por nombre", () => {
  const { available } = groupTools([tool("obs__b", handoffRateSchema), tool("obs__a", handoffRateSchema)]);
  assert.deepEqual(available[0].tools.map((t) => t.name), ["obs__a", "obs__b"]);
});

test("sourceChip", () => {
  assert.equal(sourceChip("failed"), "falló");
  assert.equal(sourceChip("stub"), "todavía no implementada");
  assert.equal(sourceChip("empty"), "sin filas");
  assert.equal(sourceChip("not_found"), "sin filas");
  assert.equal(sourceChip("data_error"), "devolvió un error");
  assert.equal(sourceChip("obsolete"), "obsoleta");
  assert.equal(sourceChip("ok"), null);
});
