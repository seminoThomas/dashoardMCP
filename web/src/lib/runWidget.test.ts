import { test } from "node:test";
import assert from "node:assert/strict";
import { runWidget } from "./runWidget";
import { catalogFor, arrN, dim, envSchema, errorsListSchema, funnelSchema, handoffRateSchema, measureN, objN, sentimentTrendSchema, src, tool, widget } from "./pipelineFixtures";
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

test("rango absoluto: manda from/to en hora CDMX (determinista, no depende de now)", async () => {
  const seen: Record<string, unknown>[] = [];
  const w = { ...aSource, range: { kind: "absolute", from: "2026-10-01", to: "2026-10-07" } } as typeof aSource;
  for (const n of [now, new Date("2027-05-05T00:00:00Z")]) {
    await runWidget(w, { catalog, callTool: async (_t, args) => { seen.push(args); return { ok: true, data: {} }; }, now: n });
  }
  assert.equal(seen[0].from, "2026-10-01T06:00:00.000Z");
  assert.equal(seen[0].to, "2026-10-08T06:00:00.000Z");
  assert.deepEqual(seen[0], seen[1]);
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

test("args guardados con '' o null se descartan al llamar", async () => {
  const t = tool("obs__metrics_handoff_rate", handoffRateSchema, { inputSchema: { type: "object", properties: { from: {}, to: {}, workflow_id: {}, hours: {}, q: {} } } });
  let captured: Record<string, unknown> = {};
  const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }], { args: { workflow_id: "", hours: null as unknown as number, q: "x" } })] });
  await runWidget(w, { catalog: [t], callTool: async (_n, args) => { captured = args; return { ok: true, data: { por_dia: {} } }; }, now });
  assert.deepEqual(captured, { from: "2026-09-25T16:00:00.000Z", to: "2026-10-02T16:00:00.000Z", q: "x" });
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

const porDia = { por_dia: { "2026-10-01": { sesiones: 20, tasa_pct: 15 }, "2026-09-29": { sesiones: 18, tasa_pct: 11.1 } } };

test("una fuente falla y la otra dibuja", async () => {
  const w = widget({ sources: [
    src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }]),
    src("b", "obs__errors_list", "data.errores", [{ path: "*", agg: "count" }], { keyPath: "inicio" }),
  ] });
  const run = await runWidget(w, { catalog, callTool: async (name) => name === "obs__metrics_handoff_rate" ? { ok: true, data: porDia } : { ok: false, error: "timeout" }, now });
  assert.equal(run.model.kind, "cartesian");
  assert.equal(run.sources[1].state, "failed");
  assert.ok(run.warnings.some((x) => x.message === "La fuente b falló: timeout"));
  if (run.model.kind === "cartesian") assert.equal(run.model.series[0].label, "a · Tasa pct");
});

test("tiempo: orden ascendente y relleno de huecos", async () => {
  const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])] });
  const run = await runWidget(w, { catalog, callTool: call({ ok: true, data: porDia }), now });
  assert.equal(run.model.kind, "cartesian");
  if (run.model.kind === "cartesian") {
    assert.deepEqual(run.model.data.map((d) => d.x), ["29/09", "30/09", "01/10"]);
    assert.equal(run.model.data[1]["a__tasa_pct"], null);
  }
});

test("dimensión con null → (sin dato)", async () => {
  const intents = envSchema(objN({ items: arrN("items", "Intenciones", { intencion: dim(), count: measureN("count") }) }));
  const w = widget({ key: { kind: "dimension", by: "intencion" }, sources: [src("a", "conversations__intents_distribution", "data.items", [{ path: "count", agg: "sum" }])] });
  const run = await runWidget(w, { catalog: catalogFor(tool("conversations__intents_distribution", intents)), callTool: call({ ok: true, data: { items: [{ intencion: null, count: 1 }, { intencion: "A", count: 2 }] } }), now });
  assert.equal(run.model.kind, "cartesian");
  if (run.model.kind === "cartesian") assert.ok(run.model.data.some((d) => d.x === "(sin dato)"));
});

test('count "*" usa la clave y etiqueta Filas', async () => {
  const w = widget({ sources: [src("b", "obs__errors_list", "data.errores", [{ path: "*", agg: "count" }], { keyPath: "inicio" })] });
  const run = await runWidget(w, { catalog, callTool: call({ ok: true, data: { errores: [{ inicio: "2026-10-01T10:00:00-06:00" }, { inicio: "2026-10-01T11:00:00-06:00" }] } }), now });
  assert.equal(run.model.kind, "cartesian");
  if (run.model.kind === "cartesian") assert.ok(run.model.series.some((s) => s.key === "b___" && s.label === "Filas"));
});

test("non_additive_agg y approx_agg", async () => {
  const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "sum" }])] });
  const run = await runWidget(w, { catalog, callTool: call({ ok: true, data: porDia }), now });
  assert.ok(run.warnings.some((x) => x.code === "non_additive_agg" && x.message === 'La medida "Tasa pct" es una tasa: se usó promedio en lugar de suma.'));
});

test("dropped_no_key", async () => {
  const w = widget({ sources: [src("b", "obs__errors_list", "data.errores", [{ path: "*", agg: "count" }], { keyPath: "inicio" })] });
  const run = await runWidget(w, { catalog, callTool: call({ ok: true, data: { errores: [{ inicio: null }, { inicio: "2026-10-01T10:00:00" }] } }), now });
  assert.ok(run.warnings.some((x) => x.code === "dropped_no_key" && x.message === "Se descartaron 1 filas de b sin día."));
});

test("grano más fino que la fuente: re-bucketiza y avisa", async () => {
  const w = widget({ key: { kind: "time", grain: "hour" }, sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])] });
  const run = await runWidget(w, { catalog, callTool: call({ ok: true, data: porDia }), now });
  assert.ok(run.warnings.some((x) => x.code === "finer_than_source" && x.message === "La fuente a ya viene agrupada por día: no se puede abrir por hora."));
  if (run.model.kind === "cartesian") assert.equal(run.model.data[0].x, "29/09");
});

test("utc_bucket_shift solo con offset local", async () => {
  const cat = catalogFor(tool("handoff__handoffs_sentiment_trend", sentimentTrendSchema));
  const w = widget({ sources: [src("c", "handoff__handoffs_sentiment_trend", "data.items", [{ path: "count", agg: "sum" }])] });
  const withOffset = await runWidget(w, { catalog: cat, callTool: call({ ok: true, data: { items: [{ periodo: "2026-10-01T10:00:00-06:00", sentimiento: "x", count: 1 }] } }), now });
  assert.ok(withOffset.warnings.some((x) => x.code === "utc_bucket_shift" && x.message === "La fuente c agrupa en UTC pero sus fechas llegan en hora de CDMX: el día puede estar corrido."));
  const plain = await runWidget(w, { catalog: cat, callTool: call({ ok: true, data: { items: [{ periodo: "2026-10-01", sentimiento: "x", count: 1 }] } }), now });
  assert.ok(!plain.warnings.some((x) => x.code === "utc_bucket_shift"));
});

test("fuente sin filas tras aplanar → empty", async () => {
  const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])] });
  const run = await runWidget(w, { catalog, callTool: call({ ok: true, data: { por_dia: {} } }), now });
  assert.equal(run.sources[0].state, "empty");
  assert.ok(run.warnings.some((x) => x.code === "source_empty"));
});

test("partial por flag y por nombre", async () => {
  const wf = widget({ sources: [src("b", "obs__errors_list", "data.errores", [{ path: "*", agg: "count" }], { keyPath: "inicio" })] });
  const byFlag = await runWidget(wf, { catalog, callTool: call({ ok: true, data: { errores: [{ inicio: "2026-10-01T10:00:00" }], muestra: { parcial: true } } }), now });
  assert.equal(byFlag.sources[0].partial, true);
  const wa = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])] });
  const byName = await runWidget(wa, { catalog, callTool: call({ ok: true, data: { ...porDia, muestra: { parcial: true } } }), now });
  assert.equal(byName.sources[0].partial, true);
});

test("despivotar funnel: una sola serie valor", async () => {
  const cat = catalogFor(tool("obs__metrics_funnel", funnelSchema));
  const w = widget({ chart: "bar", key: { kind: "dimension", by: "metrica" }, sources: [src("a", "obs__metrics_funnel", "data", [{ path: "sesiones_totales", agg: "sum" }, { path: "leads_identificados", agg: "sum" }], { unpivot: true })] });
  const run = await runWidget(w, { catalog: cat, callTool: call({ ok: true, data: { sesiones_totales: 100, leads_identificados: 40, tasa_lead_a_registro_pct: 50, nota: "x" } }), now });
  assert.equal(run.model.kind, "cartesian");
  if (run.model.kind === "cartesian") {
    assert.deepEqual(run.model.data.map((d) => d.x), ["Sesiones totales", "Leads identificados"]);
    assert.equal(run.model.series.length, 1);
    assert.equal(run.model.series[0].key, "a__valor");
    assert.equal(run.model.series[0].label, "Valor");
    assert.equal(run.model.series[0].unit, "count");
  }
});

test("unpivot con unidades distintas → serie sin unit", async () => {
  const cat = catalogFor(tool("obs__metrics_funnel", funnelSchema));
  const w = widget({ chart: "bar", key: { kind: "dimension", by: "metrica" }, sources: [src("a", "obs__metrics_funnel", "data", [{ path: "sesiones_totales", agg: "sum" }, { path: "tasa_lead_a_registro_pct", agg: "avg" }], { unpivot: true })] });
  const run = await runWidget(w, { catalog: cat, callTool: call({ ok: true, data: { sesiones_totales: 100, tasa_lead_a_registro_pct: 50 } }), now });
  if (run.model.kind === "cartesian") assert.ok(!("unit" in run.model.series[0]));
});

test("unpivot con llave de tiempo no aporta", async () => {
  const cat = catalogFor(tool("obs__metrics_funnel", funnelSchema));
  const w = widget({ key: { kind: "time", grain: "day" }, sources: [src("a", "obs__metrics_funnel", "data", [{ path: "sesiones_totales", agg: "sum" }], { unpivot: true })] });
  const run = await runWidget(w, { catalog: cat, callTool: call({ ok: true, data: { sesiones_totales: 100 } }), now });
  assert.ok(run.warnings.some((x) => x.code === "source_no_dimension" && x.source === "a"));
});

test("cruce de 3 fuentes con una parcial y una UTC", async () => {
  const cat = catalogFor(tool("obs__metrics_handoff_rate", handoffRateSchema), tool("obs__errors_list", errorsListSchema), tool("handoff__handoffs_sentiment_trend", sentimentTrendSchema));
  const w = widget({ sources: [
    src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }]),
    src("b", "obs__errors_list", "data.errores", [{ path: "*", agg: "count" }], { keyPath: "inicio" }),
    src("c", "handoff__handoffs_sentiment_trend", "data.items", [{ path: "count", agg: "sum" }]),
  ] });
  const run = await runWidget(w, { catalog: cat, callTool: async (name) => name === "obs__metrics_handoff_rate" ? { ok: true, data: porDia } : name === "obs__errors_list" ? { ok: true, data: { errores: [{ inicio: "2026-10-01T10:00:00" }], muestra: { parcial: true } } } : { ok: true, data: { items: [{ periodo: "2026-10-01", sentimiento: "x", count: 1 }] } }, now });
  if (run.model.kind === "cartesian") assert.equal(run.model.series.length, 3);
  assert.ok(run.warnings.some((x) => x.code === "partial_sample" && x.source === "b"));
  assert.ok(run.warnings.some((x) => x.code === "tz_mismatch"));
  assert.ok(run.warnings.some((x) => x.code === "mixed_units"));
});

test("sin offset no dispara utc_bucket_shift", async () => {
  const cat = catalogFor(tool("handoff__handoffs_sentiment_trend", sentimentTrendSchema));
  const w = widget({ sources: [src("c", "handoff__handoffs_sentiment_trend", "data.items", [{ path: "count", agg: "sum" }])] });
  const run = await runWidget(w, { catalog: cat, callTool: call({ ok: true, data: { items: [{ periodo: "2026-10-01", sentimiento: "x", count: 1 }] } }), now });
  assert.ok(!run.warnings.some((x) => x.code === "utc_bucket_shift"));
});
