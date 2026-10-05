import { test } from "node:test";
import assert from "node:assert/strict";
import { runWidget } from "./runWidget";
import { catalogFor, errorsListSchema, handoffRateSchema, src, tool, widget } from "./pipelineFixtures";
import type { ToolResult } from "./types";

const now = new Date("2026-10-02T15:04:05Z");
const catalog = catalogFor(tool("obs__metrics_handoff_rate", handoffRateSchema), tool("obs__errors_list", errorsListSchema));
const aSource = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])] });
const call = (result: ToolResult) => async () => result;

test("callTool que lanza no rompe el widget", async () => {
  const run = await runWidget(aSource, { catalog, callTool: async () => { throw new Error("red caída"); }, now });
  assert.equal(run.sources[0].state, "failed");
  assert.equal(run.sources[0].message, "red caída");
  assert.equal(run.model.kind, "empty");
});

test("STUB → state stub y aviso source_stub", async () => {
  const run = await runWidget(aSource, { catalog, callTool: call({ ok: true, data: { mensaje: "TODO", params_recibidos: {}, motivo_bloqueo: "x" } }), now });
  assert.equal(run.sources[0].state, "stub");
  assert.ok(run.warnings.some((w) => w.code === "source_stub" && w.message === "La fuente a todavía no está implementada."));
});

test("ok:false y data_error", async () => {
  const failed = await runWidget(aSource, { catalog, callTool: call({ ok: false, error: "timeout" }), now });
  assert.equal(failed.sources[0].state, "failed");
  assert.ok(failed.warnings.some((w) => w.code === "source_failed" && w.message === "La fuente a falló: timeout"));
  const de = await runWidget(aSource, { catalog, callTool: call({ ok: true, data: { items: [], total: 0, error: "HubSpot 401" } }), now });
  assert.equal(de.sources[0].state, "data_error");
  assert.ok(de.warnings.some((w) => w.code === "source_failed" && w.message === "La fuente a falló: HubSpot 401"));
});

test("empty y not_found → source_empty", async () => {
  for (const result of [{ ok: true, data: {} }, { ok: true, data: null }, { ok: true, data: { found: false } }] as ToolResult[]) {
    const run = await runWidget(aSource, { catalog, callTool: call(result), now });
    assert.ok(["empty", "not_found"].includes(run.sources[0].state), JSON.stringify(result));
    assert.ok(run.warnings.some((w) => w.code === "source_empty" && w.message === "La fuente a no devolvió filas."));
  }
});

test("fuente obsoleta no llama a callTool", async () => {
  let called = false;
  const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.items", [{ path: "tasa_pct", agg: "avg" }])] });
  const run = await runWidget(w, { catalog, callTool: async () => { called = true; return { ok: true, data: {} }; }, now });
  assert.equal(run.sources[0].state, "obsolete");
  assert.equal(called, false);
  assert.ok(run.warnings.some((w) => w.code === "source_failed" && w.message === "La fuente a quedó obsoleta: la tool o el contrato cambiaron."));
});

test("rango y args", async () => {
  const t = tool("obs__metrics_handoff_rate", handoffRateSchema, { inputSchema: { type: "object", properties: { from: {}, to: {}, workflow_id: {} } } });
  let captured: Record<string, unknown> = {};
  const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }], { args: { workflow_id: "abc" } })] });
  await runWidget(w, { catalog: [t], callTool: async (_n, args) => { captured = args; return { ok: true, data: { por_dia: {} } }; }, now });
  assert.deepEqual(captured, { from: "2026-09-25T16:00:00.000Z", to: "2026-10-02T16:00:00.000Z", workflow_id: "abc" });

  let captured2: Record<string, unknown> = {};
  const t2 = tool("obs__metrics_handoff_rate", handoffRateSchema, { inputSchema: { type: "object", properties: { workflow_id: {} } } });
  await runWidget(w, { catalog: [t2], callTool: async (_n, args) => { captured2 = args; return { ok: true, data: { por_dia: {} } }; }, now });
  assert.deepEqual(captured2, { workflow_id: "abc" });
});

test("todas excluidas → modelo empty con avisos", async () => {
  const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.items", [{ path: "tasa_pct", agg: "avg" }])] });
  const run = await runWidget(w, { catalog, callTool: call({ ok: true, data: {} }), now });
  assert.equal(run.model.kind, "empty");
  assert.ok(run.warnings.length > 0);
});

test("fetchedAt y orden de sources", async () => {
  const w = widget({ sources: [
    src("b", "obs__errors_list", "data.errores", [{ path: "*", agg: "count" }], { keyPath: "inicio" }),
    src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }]),
  ] });
  const run = await runWidget(w, { catalog, callTool: call({ ok: true, data: {} }), now });
  assert.equal(run.fetchedAt, now.getTime());
  assert.deepEqual(run.sources.map((s) => s.alias), ["b", "a"]);
});
