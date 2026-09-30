import { test } from "node:test";
import assert from "node:assert/strict";
import { stageLabel, toView } from "./widgetViews";

const TODO = {
  mensaje: 'TODO: implementar la op real "metrics.latency"',
  params_recibidos: { from: "a", to: "b" },
  motivo_bloqueo: "Requiere WF-collector con persistencia de métricas — no provisionado todavía.",
};

test("un stub TODO del MCP se muestra como 'no disponible' con el motivo, sin los params", () => {
  const v = toView("latency", TODO);
  assert.deepEqual(v, { kind: "unavailable", reason: TODO.motivo_bloqueo });
});

test("objeto vacío o lista vacía → sin datos", () => {
  assert.equal(toView("handoff-sentiment", {}).kind, "empty");
  assert.equal(toView("handoff-stats", { group_by: "motivo", items: [], total_eventos: 0 }).kind, "empty");
});

test("intenciones: barras con etiqueta, y las intenciones malformadas caen en 'Sin clasificar'", () => {
  const v = toView("intents", {
    items: [
      { intencion: "SERVICIO", periodo: null, count: 55 },
      { intencion: "FAQ", periodo: null, count: 6 },
      { intencion: { intencion: null }, periodo: null, count: 1 },
    ],
  });
  assert.equal(v.kind, "bars");
  assert.ok(v.kind === "bars");
  assert.deepEqual(
    v.bars.map((b) => [b.label, b.value]),
    [["Servicio", 55], ["FAQ", 6], ["Sin clasificar", 1]],
  );
});

test("pipeline: etapas con nombre legible, montos en la moneda detectada y total arriba", () => {
  const v = toView("pipeline", {
    total_deals_en_pagina: 65,
    monto_total: 6579011.76,
    moneda_detectada: "MXN",
    por_etapa: { "44025759": { count: 6, monto: 1566200 }, closedwon: { count: 7, monto: 32632.76 } },
    pagina_completa: true,
    nota: null,
  });
  assert.equal(v.kind, "composite");
  assert.ok(v.kind === "composite");
  const stats = v.parts.find((p) => p.kind === "stats");
  assert.ok(stats && stats.kind === "stats");
  assert.deepEqual(stats.items.map((i) => i.value), ["65", "$6.58 M MXN"]);
  const bars = v.parts.find((p) => p.kind === "bars");
  assert.ok(bars && bars.kind === "bars");
  assert.deepEqual(bars.bars.map((b) => b.label), ["Etapa 44025759", "Cerrado ganado"]);
  assert.equal(bars.bars[1].display, "7 deals · $32.6 mil MXN");
});

test("pipeline con página incompleta avisa", () => {
  const v = toView("pipeline", { total_deals_en_pagina: 100, monto_total: 1, moneda_detectada: "USD", por_etapa: {}, pagina_completa: false });
  assert.ok(v.kind === "composite" && v.notes.some((n) => /parcial/i.test(n)));
});

test("embudo: pasos en orden y la nota como aclaración", () => {
  const v = toView("funnel", {
    sesiones_totales: 24,
    leads_identificados: 1,
    leads_registrados_hubspot: 1,
    cotizaciones_enviadas: 0,
    tasa_lead_a_registro_pct: 100,
    nota: "solo cuenta sesiones posteriores al fix",
  });
  assert.ok(v.kind === "composite");
  const funnel = v.parts.find((p) => p.kind === "bars");
  assert.ok(funnel && funnel.kind === "bars");
  assert.deepEqual(funnel.bars.map((b) => b.value), [24, 1, 1, 0]);
  assert.deepEqual(v.notes, ["solo cuenta sesiones posteriores al fix"]);
});

test("sesiones activas: resumen por estado y SLA en vez de una barra por sesión", () => {
  const s = (estado_fsm: string, sla: string) => ({ session_id: "x", estado_fsm, etapa: "SERVICIO", sla, ultimo_evento_en: "2026-09-30T16:00:00-06:00" });
  const v = toView("sessions-active", { items: [s("HANDOFF", "SLA_OK"), s("HANDOFF", "SLA_WARNING"), s("CLASIFICADO", "SLA_OK")] });
  assert.ok(v.kind === "composite");
  const stats = v.parts.find((p) => p.kind === "stats");
  assert.ok(stats && stats.kind === "stats");
  assert.deepEqual(stats.items.map((i) => [i.label, i.value]), [["Activas", "3"], ["Con alerta de SLA", "1"]]);
  const bars = v.parts.find((p) => p.kind === "bars");
  assert.ok(bars && bars.kind === "bars");
  assert.deepEqual(bars.bars.map((b) => [b.label, b.value]), [["Handoff", 2], ["Clasificado", 1]]);
});

test("tiempo de respuesta: métrica principal legible y el método como aclaración", () => {
  const v = toView("handoff-response", {
    tareas_analizadas: 2,
    tareas_sin_fecha_completado: 0,
    tiempo_respuesta_promedio_ms: 34208019,
    tiempo_respuesta_promedio_horas: 9.5,
    metodo: "Proxy: hs_createdate",
  });
  assert.ok(v.kind === "composite");
  const stats = v.parts[0];
  assert.ok(stats.kind === "stats");
  assert.deepEqual(stats.items.map((i) => [i.label, i.value]), [
    ["Tiempo promedio", "9.5 h"],
    ["Tareas analizadas", "2"],
    ["Sin fecha de cierre", "0"],
  ]);
  assert.deepEqual(v.notes, ["Proxy: hs_createdate"]);
});

test("widget sin vista propia: stats legibles, sin objetos crudos", () => {
  const v = toView("otro", { total_eventos: 3, deals_por_moneda: { MXN: 2 } });
  assert.ok(v.kind === "stats");
  assert.deepEqual(v.items.map((i) => [i.label, i.value]), [["Total de eventos", "3"], ["Deals por moneda", "MXN: 2"]]);
});

test("stageLabel traduce etapas estándar de HubSpot", () => {
  assert.equal(stageLabel("qualifiedtobuy"), "Calificado para comprar");
  assert.equal(stageLabel("closedlost"), "Cerrado perdido");
  assert.equal(stageLabel("123"), "Etapa 123");
});
