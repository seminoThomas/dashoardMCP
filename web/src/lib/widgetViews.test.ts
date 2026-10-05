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
  const table = v.parts.find((p) => p.kind === "table");
  assert.ok(table && table.kind === "table");
  assert.deepEqual(table.rows.map((r) => r[3]), ["En tiempo", "En riesgo", "En tiempo"]);
});

test("SLA_BREACHED se muestra como Vencido", () => {
  const s = (sla: string) => ({ session_id: "s", telefono: "x", etapa: "SERVICIO", sla, ultimo_evento_en: "2026-10-01T10:00:00-06:00" });
  const v = toView("sessions-active", { items: [s("SLA_BREACHED"), s("SLA_OK"), s("SLA_WARNING")], total: 3, ventana_horas: 24 });
  assert.ok(v.kind === "composite");
  const table = v.parts.find((p) => p.kind === "table");
  assert.ok(table && table.kind === "table");
  assert.ok(table.rows.some((r) => r.includes("Vencido")));
  assert.ok(!table.rows.some((r) => r.includes("Sla breached")));
  assert.ok(table.rows.some((r) => r.includes("En tiempo")));
  assert.ok(table.rows.some((r) => r.includes("En riesgo")));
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

// ---- Tools implementadas el 2026-10-01 (formas reales de prod) ----

const rango = { desde: "2026-09-24T09:01:03-06:00", hasta: "2026-10-01T09:01:03-06:00", por_defecto: false };
const partOf = <K extends string>(v: ReturnType<typeof toView>, kind: K, title?: string) => {
  assert.ok(v.kind === "composite", `esperaba composite, vino ${v.kind}`);
  const p = v.parts.find((x) => x.kind === kind && (title === undefined || ("title" in x && x.title === title)));
  assert.ok(p, `falta la parte ${kind} ${title ?? ""}`);
  return p as Extract<typeof p, { kind: K }>;
};

test("un error de la fuente completa (data.error) se muestra como falla, no como 'sin datos'", () => {
  const v = toView("latency", { rango, error: "La API de n8n no devolvió JSON válido" });
  assert.deepEqual(v, { kind: "failed", message: "La API de n8n no devolvió JSON válido" });
});

test("latencia: mediana de producción arriba, por workflow y por ruta", () => {
  const v = toView("latency", {
    rango,
    respuesta_por_mensaje: [
      { workflow: "Chatbot Treble (producción)", respuesta_por_mensaje: { cantidad: 47, p50_s: 65.6, p90_s: 99.5 }, muestra: { parcial: false } },
      { workflow: "Chatbot Treble (test)", respuesta_por_mensaje: { cantidad: 74, p50_s: 51.3, p90_s: 74.4 }, muestra: { parcial: true } },
      { workflow: "Roto", error: "timeout" },
    ],
    clasificacion_a_respuesta_por_ruta: { SERVICIO: { cantidad: 25, p50_s: 130, p90_s: 413.1 }, FAQ: { cantidad: 1, p50_s: 93.6, p90_s: 93.6 } },
    nota: "explicación",
  });
  const stats = partOf(v, "stats");
  assert.deepEqual(stats.items.map((i) => [i.label, i.value]), [
    ["Mediana en producción", "1.1 min"],
    ["P90 en producción", "1.7 min"],
    ["Mensajes medidos", "47"],
  ]);
  const wf = partOf(v, "bars", "Respuesta por mensaje (mediana)");
  assert.deepEqual(wf.bars.map((b) => [b.label, b.value, b.display]), [
    ["Chatbot Treble (producción)", 65.6, "1.1 min · p90 1.7 min · 47 msj"],
    ["Chatbot Treble (test)", 51.3, "51.3 s · p90 1.2 min · 74 msj"],
  ]);
  const rutas = partOf(v, "bars", "De clasificación a respuesta, por ruta (mediana)");
  assert.deepEqual(rutas.bars.map((b) => b.label), ["Servicio", "FAQ"]);
  assert.equal(rutas.bars[1].display, "1.6 min · p90 1.6 min · 1 sesión");
  assert.ok(v.kind === "composite");
  assert.ok(v.notes.includes("explicación"));
  assert.ok(v.notes.some((n) => n.includes("Roto") && n.includes("timeout")));
  assert.ok(v.notes.some((n) => /parcial/i.test(n) && n.includes("Chatbot Treble (test)")));
});

test("derivación a humano: tasa arriba, por intención, por día ordenado y motivos", () => {
  const v = toView("handoff-rate", {
    rango,
    sesiones: 28,
    derivadas_a_humano: 14,
    tasa_derivacion_pct: 50,
    por_intencion_inicial: { SERVICIO: { sesiones: 22, derivadas: 12, tasa_pct: 54.5 }, CIERRE: { sesiones: 1, derivadas: 0, tasa_pct: 0 } },
    por_dia: { "2026-09-30": { sesiones: 8, derivadas: 6, tasa_pct: 75 }, "2026-09-28": { sesiones: 6, derivadas: 1, tasa_pct: 16.7 } },
    motivos_de_derivacion: { DECISION_DEL_BOT: 14 },
    nota: "cómo se cuenta",
  });
  assert.deepEqual(partOf(v, "stats").items.map((i) => [i.label, i.value]), [
    ["Tasa de derivación", "50%"],
    ["Derivadas", "14"],
    ["Sesiones", "28"],
  ]);
  assert.deepEqual(partOf(v, "bars", "Por intención inicial").bars.map((b) => [b.label, b.display]), [
    ["Servicio", "54.5% · 12 de 22"],
    ["Cierre", "0% · 0 de 1"],
  ]);
  assert.deepEqual(partOf(v, "bars", "Por día").bars.map((b) => b.label), ["28/09", "30/09"]);
  assert.deepEqual(partOf(v, "bars", "Motivos").bars.map((b) => [b.label, b.value]), [["Decisión del bot", 14]]);
});

test("errores: total, top de workflows y tabla solo con los que traen detalle", () => {
  const v = toView("errors", {
    rango,
    total: 124,
    por_workflow: { Scraper: 29, "Detección de errores": 17 },
    errores: [
      { workflow: "Detección de errores", inicio: "2026-10-01T08:43:32-06:00", nodo_con_error: "Send a message", mensaje: "Parameter 'blocksUi' could not be parsed" },
      { workflow: "Scraper", inicio: "2026-09-30T08:00:00-06:00" },
    ],
    muestra: { ejecuciones_con_error_leidas: 250, parcial: true },
    nota: "detalle de los 10 más recientes",
  });
  assert.deepEqual(partOf(v, "stats").items.map((i) => [i.label, i.value]), [
    ["Errores", "124"],
    ["Workflows afectados", "2"],
  ]);
  assert.deepEqual(partOf(v, "bars", "Por workflow").bars.map((b) => [b.label, b.value]), [["Scraper", 29], ["Detección de errores", 17]]);
  const table = partOf(v, "table");
  assert.deepEqual(table.columns, ["Cuándo", "Workflow", "Nodo", "Error"]);
  assert.equal(table.rows.length, 1);
  assert.equal(table.rows[0][3], "Parameter 'blocksUi' could not be parsed");
  assert.ok(v.kind === "composite" && v.notes.some((n) => /parcial/i.test(n) && n.includes("250")));
});

test("corridas de IA: tabla por agente, totales y errores del modelo principal", () => {
  const v = toView("ai-runs", {
    rango,
    por_agente: [
      { agente: "WA-03 Router (intención)", corridas: 40, fallidas: 0, duracion: { p50_s: 16.7, p90_s: 37.4 }, usaron_modelo_de_respaldo: 0, tasa_respaldo_pct: 0, errores_modelo_principal: {} },
      {
        agente: "WA-11a Extractor",
        corridas: 39,
        fallidas: 2,
        duracion: { p50_s: 6.4, p90_s: 26.4 },
        usaron_modelo_de_respaldo: 4,
        tasa_respaldo_pct: 10.3,
        errores_modelo_principal: { "Cannot read properties of undefined (reading 'map')": 5 },
      },
      { agente: "WA-11b", error: "La API de n8n falló" },
    ],
    nota: "últimas 40 corridas",
  });
  assert.deepEqual(partOf(v, "stats").items.map((i) => [i.label, i.value]), [
    ["Corridas", "79"],
    ["Fallidas", "2"],
    ["Usaron modelo de respaldo", "4"],
  ]);
  const table = partOf(v, "table");
  assert.deepEqual(table.columns, ["Agente", "Corridas", "Fallidas", "Mediana", "P90", "Respaldo"]);
  assert.deepEqual(table.rows[1], ["WA-11a Extractor", "39", "2", "6.4 s", "26.4 s", "4 (10.3%)"]);
  assert.equal(table.rows.length, 2);
  assert.ok(v.kind === "composite");
  assert.ok(v.notes.some((n) => n.includes("WA-11a Extractor") && n.includes("×5")));
  assert.ok(v.notes.some((n) => n.includes("WA-11b") && n.includes("La API de n8n falló")));
});

test("respuestas enviadas: totales, por acción, por desenlace y últimas respuestas", () => {
  const v = toView("deliveries", {
    rango,
    total: 62,
    sesiones: 27,
    por_accion: { CONTINUAR: 47, HANDOFF: 14 },
    por_desenlace: { SIN_DATO: 37, DERIVADO_ASESOR: 14 },
    entregas: [{ timestamp: "2026-10-01T08:44:38-06:00", telefono: "+520000", accion: "HANDOFF", desenlace: "DERIVADO_ASESOR", respuesta: "x".repeat(300) }],
    truncado: true,
  });
  assert.deepEqual(partOf(v, "stats").items.map((i) => [i.label, i.value]), [
    ["Respuestas enviadas", "62"],
    ["Sesiones", "27"],
  ]);
  assert.deepEqual(partOf(v, "bars", "Por acción").bars.map((b) => b.label), ["Continuar", "Handoff"]);
  assert.deepEqual(partOf(v, "bars", "Por desenlace").bars.map((b) => b.label), ["Sin dato", "Derivado asesor"]);
  const table = partOf(v, "table");
  assert.deepEqual(table.columns, ["Cuándo", "Teléfono", "Acción", "Desenlace", "Respuesta"]);
  // Hora de CDMX (la del negocio y la de n8n), sin importar la zona horaria de quien mira.
  assert.equal(table.rows[0][0], "01/10, 08:44");
  assert.ok(table.rows[0][4].length <= 141 && table.rows[0][4].endsWith("…"));
  assert.ok(v.kind === "composite" && v.notes.some((n) => /más recientes/i.test(n)));
});
