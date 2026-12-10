import { detectShape, type Row } from "./dataShape";
import { formatDuration, formatMoney, formatNumber, formatValue, humanizeKey } from "./format";

// Traduce la respuesta cruda de cada tool a algo que un usuario entiende de un vistazo.
// La UI solo sabe dibujar estas piezas; nunca muestra el JSON de la tool.

export type Stat = { label: string; value: string };
export type Bar = { label: string; value: number; display?: string };
export type Part =
  | { kind: "stats"; items: Stat[] }
  | { kind: "bars"; title?: string; bars: Bar[] }
  | { kind: "table"; columns: string[]; rows: string[][] };
export type View =
  | Part
  | { kind: "unavailable"; reason: string }
  | { kind: "failed"; message: string }
  | { kind: "empty" }
  | { kind: "composite"; parts: Part[]; notes: string[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

const STAGES: Record<string, string> = {
  appointmentscheduled: "Cita agendada",
  qualifiedtobuy: "Calificado para comprar",
  presentationscheduled: "Presentación agendada",
  decisionmakerboughtin: "Decisor convencido",
  contractsent: "Contrato enviado",
  closedwon: "Cerrado ganado",
  closedlost: "Cerrado perdido",
};

export function stageLabel(stage: string): string {
  if (STAGES[stage]) return STAGES[stage];
  return /^\d+$/.test(stage) ? `Etapa ${stage}` : humanizeKey(stage);
}

const ENUMS: Record<string, string> = {
  DECISION_DEL_BOT: "Decisión del bot",
  SIN_CLASIFICAR: "Sin clasificar",
  SESION_CERRADA_CORTESIA: "Cerrada por cortesía",
  FAQ_RESUELTA: "FAQ resuelta",
  SLA_OK: "En tiempo",
  SLA_WARNING: "En riesgo",
  SLA_BREACHED: "Vencido",
};

/** "SERVICIO" → "Servicio", "FUERA_DE_TEMA" → "Fuera de tema"; siglas cortas ("FAQ") quedan igual. */
function enumLabel(v: unknown): string {
  if (typeof v !== "string" || v.trim() === "") return "Sin clasificar";
  if (Object.hasOwn(ENUMS, v)) return ENUMS[v];
  if (v.length <= 3) return v;
  const s = v.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function countBy(rows: Row[], key: string): Bar[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const label = enumLabel(r[key]);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

const notesFrom = (...values: unknown[]) => values.filter((v): v is string => typeof v === "string" && v.trim() !== "");

function isTodoStub(d: unknown): d is Obj {
  return isObj(d) && typeof d.mensaje === "string" && d.mensaje.startsWith("TODO");
}

function isEmpty(d: unknown): boolean {
  if (d === null || d === undefined) return true;
  if (Array.isArray(d)) return d.length === 0;
  if (!isObj(d)) return false;
  if (Object.keys(d).length === 0) return true;
  return Array.isArray(d.items) && d.items.length === 0;
}

function intents(d: Obj): View {
  const items = (Array.isArray(d.items) ? d.items : []).filter(isObj);
  const merged = new Map<string, number>();
  for (const it of items) {
    const label = enumLabel(it.intencion);
    merged.set(label, (merged.get(label) ?? 0) + num(it.count));
  }
  const bars = [...merged].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  return { kind: "bars", bars };
}

function pipeline(d: Obj): View {
  const currency = typeof d.moneda_detectada === "string" ? d.moneda_detectada : "";
  const stages = isObj(d.por_etapa) ? Object.entries(d.por_etapa) : [];
  const bars = stages
    .map(([stage, v]) => {
      const s = isObj(v) ? v : {};
      const count = num(s.count);
      return { label: stageLabel(stage), value: num(s.monto), display: `${count} ${count === 1 ? "deal" : "deals"} · ${formatMoney(num(s.monto), currency)}` };
    })
    .sort((a, b) => b.value - a.value);
  const parts: Part[] = [
    {
      kind: "stats",
      items: [
        { label: "Deals", value: formatNumber(num(d.total_deals_en_pagina)) },
        { label: "Monto total", value: formatMoney(num(d.monto_total), currency) },
      ],
    },
  ];
  if (bars.length > 0) parts.push({ kind: "bars", title: "Monto por etapa", bars });
  const notes = notesFrom(d.alerta_moneda_mixta, d.nota);
  if (d.pagina_completa === false) notes.unshift("Datos parciales: HubSpot devolvió solo la primera página de deals.");
  return { kind: "composite", parts, notes };
}

function funnel(d: Obj): View {
  const steps: [string, string][] = [
    ["sesiones_totales", "Sesiones"],
    ["leads_identificados", "Leads identificados"],
    ["leads_registrados_hubspot", "Registrados en HubSpot"],
    ["cotizaciones_enviadas", "Cotizaciones enviadas"],
  ];
  const parts: Part[] = [{ kind: "bars", bars: steps.filter(([k]) => k in d).map(([k, label]) => ({ label, value: num(d[k]) })) }];
  const rates = ["tasa_lead_a_registro_pct", "tasa_registro_a_cotizacion_pct"].filter((k) => k in d);
  if (rates.length > 0) parts.push({ kind: "stats", items: rates.map((k) => ({ label: humanizeKey(k), value: formatValue(d[k], k) })) });
  return { kind: "composite", parts, notes: notesFrom(d.nota) };
}

function formatWhen(iso: unknown): string {
  if (typeof iso !== "string") return "—";
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return iso;
  // Hora de CDMX: es la del negocio y la que usa n8n, sin importar dónde esté quien mira el panel.
  return t.toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

function sessionsActive(d: Obj): View {
  const rows = (Array.isArray(d.items) ? d.items : []).filter(isObj);
  const withAlert = rows.filter((r) => typeof r.sla === "string" && r.sla !== "SLA_OK").length;
  return {
    kind: "composite",
    parts: [
      {
        kind: "stats",
        items: [
          { label: "Activas", value: formatNumber(rows.length) },
          { label: "Con alerta de SLA", value: formatNumber(withAlert) },
        ],
      },
      { kind: "bars", title: "Por estado", bars: countBy(rows, "estado_fsm") },
      {
        kind: "table",
        columns: ["Teléfono", "Estado", "Etapa", "SLA", "Último evento"],
        rows: rows
          .slice(0, 20)
          .map((r) => [formatValue(r.telefono), enumLabel(r.estado_fsm), enumLabel(r.etapa), enumLabel(r.sla), formatWhen(r.ultimo_evento_en)]),
      },
    ],
    notes: [],
  };
}

function handoffResponse(d: Obj): View {
  return {
    kind: "composite",
    parts: [
      {
        kind: "stats",
        items: [
          { label: "Tiempo promedio", value: formatDuration(num(d.tiempo_respuesta_promedio_ms)) },
          { label: "Tareas analizadas", value: formatNumber(num(d.tareas_analizadas)) },
          { label: "Sin fecha de cierre", value: formatNumber(num(d.tareas_sin_fecha_completado)) },
        ],
      },
    ],
    notes: notesFrom(d.metodo),
  };
}

// ---- Tools de observabilidad y entregas (implementadas en n8n el 2026-10-01) ----
// Si una fuente puntual falla, n8n deja { workflow|agente, error } en ese elemento: se informa
// como aclaración y el resto se muestra igual.

const secs = (s: unknown) => formatDuration(num(s) * 1000);
const objs = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
const entriesOf = (v: unknown) => (isObj(v) ? Object.entries(v) : []);
const clip = (t: unknown, max: number) => {
  const s = typeof t === "string" ? t : formatValue(t);
  return s.length > max ? `${s.slice(0, max)}…` : s;
};
const dayLabel = (iso: string) => {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[2]}/${m[1]}` : iso;
};
const failedNote = (who: unknown, error: unknown) => `${formatValue(who)}: no se pudo leer (${formatValue(error)}).`;

function latency(d: Obj): View {
  const all = objs(d.respuesta_por_mensaje);
  const ok = all.filter((w) => isObj(w.respuesta_por_mensaje));
  const notes = all.filter((w) => w.error !== undefined).map((w) => failedNote(w.workflow, w.error));
  const stat = (w: Obj) => w.respuesta_por_mensaje as Obj;
  const prod = ok.find((w) => /producci/i.test(String(w.workflow))) ?? ok[0];
  const parts: Part[] = [];
  if (prod) {
    parts.push({
      kind: "stats",
      items: [
        { label: "Mediana en producción", value: secs(stat(prod).p50_s) },
        { label: "P90 en producción", value: secs(stat(prod).p90_s) },
        { label: "Mensajes medidos", value: formatNumber(num(stat(prod).cantidad)) },
      ],
    });
  }
  parts.push({
    kind: "bars",
    title: "Respuesta por mensaje (mediana)",
    bars: ok.map((w) => ({
      label: formatValue(w.workflow),
      value: num(stat(w).p50_s),
      display: `${secs(stat(w).p50_s)} · p90 ${secs(stat(w).p90_s)} · ${formatNumber(num(stat(w).cantidad))} msj`,
    })),
  });
  parts.push({
    kind: "bars",
    title: "De clasificación a respuesta, por ruta (mediana)",
    bars: entriesOf(d.clasificacion_a_respuesta_por_ruta)
      .map(([route, v]) => {
        const r = isObj(v) ? v : {};
        return { label: enumLabel(route), value: num(r.p50_s), display: `${secs(r.p50_s)} · p90 ${secs(r.p90_s)} · ${formatNumber(num(r.cantidad))} ${num(r.cantidad) === 1 ? "sesión" : "sesiones"}` };
      })
      .sort((a, b) => b.value - a.value),
  });
  for (const w of ok) {
    if (isObj(w.muestra) && w.muestra.parcial === true) notes.push(`Muestra parcial en ${formatValue(w.workflow)}: el rango pedido quedó cubierto solo en parte.`);
  }
  return { kind: "composite", parts, notes: [...notes, ...notesFrom(d.nota)] };
}

function rateBars(v: unknown): Bar[] {
  return entriesOf(v).map(([key, x]) => {
    const r = isObj(x) ? x : {};
    return { label: key, value: num(r.tasa_pct), display: `${formatNumber(num(r.tasa_pct))}% · ${formatNumber(num(r.derivadas))} de ${formatNumber(num(r.sesiones))}` };
  });
}

function handoffRate(d: Obj): View {
  return {
    kind: "composite",
    parts: [
      {
        kind: "stats",
        items: [
          { label: "Tasa de derivación", value: `${formatNumber(num(d.tasa_derivacion_pct))}%` },
          { label: "Derivadas", value: formatNumber(num(d.derivadas_a_humano)) },
          { label: "Sesiones", value: formatNumber(num(d.sesiones)) },
        ],
      },
      { kind: "bars", title: "Por intención inicial", bars: rateBars(d.por_intencion_inicial).map((b) => ({ ...b, label: enumLabel(b.label) })) },
      {
        kind: "bars",
        title: "Por día",
        bars: rateBars(d.por_dia)
          .sort((a, b) => a.label.localeCompare(b.label))
          .map((b) => ({ ...b, label: dayLabel(b.label) })),
      },
      {
        kind: "bars",
        title: "Motivos",
        bars: entriesOf(d.motivos_de_derivacion)
          .map(([k, v]) => ({ label: enumLabel(k), value: num(v) }))
          .sort((a, b) => b.value - a.value),
      },
    ],
    notes: notesFrom(d.nota),
  };
}

function errors(d: Obj): View {
  const byWf = entriesOf(d.por_workflow)
    .map(([label, v]) => ({ label, value: num(v) }))
    .sort((a, b) => b.value - a.value);
  const detailed = objs(d.errores).filter((e) => e.nodo_con_error != null || e.mensaje != null);
  const notes = notesFrom(d.nota);
  const muestra = isObj(d.muestra) ? d.muestra : {};
  if (muestra.parcial === true) {
    notes.unshift(`Muestra parcial: se leyeron las últimas ${formatNumber(num(muestra.ejecuciones_con_error_leidas))} ejecuciones con error; puede haber más en el rango.`);
  }
  return {
    kind: "composite",
    parts: [
      {
        kind: "stats",
        items: [
          { label: "Errores", value: formatNumber(num(d.total)) },
          { label: "Workflows afectados", value: formatNumber(byWf.length) },
        ],
      },
      { kind: "bars", title: "Por workflow", bars: byWf.slice(0, 10) },
      {
        kind: "table",
        columns: ["Cuándo", "Workflow", "Nodo", "Error"],
        rows: detailed.map((e) => [formatWhen(e.inicio), formatValue(e.workflow), formatValue(e.nodo_con_error), clip(e.mensaje, 160)]),
      },
    ],
    notes,
  };
}

function aiRuns(d: Obj): View {
  const all = objs(d.por_agente);
  const ok = all.filter((a) => a.error === undefined);
  const sum = (k: string) => ok.reduce((acc, a) => acc + num(a[k]), 0);
  const notes = all.filter((a) => a.error !== undefined).map((a) => failedNote(a.agente, a.error));
  for (const a of ok) {
    for (const [msg, n] of entriesOf(a.errores_modelo_principal)) {
      notes.push(`${formatValue(a.agente)}: el modelo principal falló ×${formatNumber(num(n))} — "${clip(msg, 120)}"`);
    }
  }
  return {
    kind: "composite",
    parts: [
      {
        kind: "stats",
        items: [
          { label: "Corridas", value: formatNumber(sum("corridas")) },
          { label: "Fallidas", value: formatNumber(sum("fallidas")) },
          { label: "Usaron modelo de respaldo", value: formatNumber(sum("usaron_modelo_de_respaldo")) },
        ],
      },
      {
        kind: "table",
        columns: ["Agente", "Corridas", "Fallidas", "Mediana", "P90", "Respaldo"],
        rows: ok.map((a) => {
          const dur = isObj(a.duracion) ? a.duracion : {};
          return [
            formatValue(a.agente),
            formatNumber(num(a.corridas)),
            formatNumber(num(a.fallidas)),
            secs(dur.p50_s),
            secs(dur.p90_s),
            `${formatNumber(num(a.usaron_modelo_de_respaldo))} (${formatNumber(num(a.tasa_respaldo_pct))}%)`,
          ];
        }),
      },
    ],
    notes: [...notes, ...notesFrom(d.nota)],
  };
}

function deliveries(d: Obj): View {
  const counts = (v: unknown) =>
    entriesOf(v)
      .map(([k, n]) => ({ label: enumLabel(k), value: num(n) }))
      .sort((a, b) => b.value - a.value);
  const notes = notesFrom(d.nota);
  if (d.truncado === true) notes.unshift("Se muestran las respuestas más recientes; en el rango hay más.");
  return {
    kind: "composite",
    parts: [
      {
        kind: "stats",
        items: [
          { label: "Respuestas enviadas", value: formatNumber(num(d.total)) },
          { label: "Sesiones", value: formatNumber(num(d.sesiones)) },
        ],
      },
      { kind: "bars", title: "Por acción", bars: counts(d.por_accion) },
      { kind: "bars", title: "Por desenlace", bars: counts(d.por_desenlace) },
      {
        kind: "table",
        columns: ["Cuándo", "Teléfono", "Acción", "Desenlace", "Respuesta"],
        rows: objs(d.entregas)
          .slice(0, 30)
          .map((e) => [formatWhen(e.timestamp), formatValue(e.telefono), enumLabel(e.accion), enumLabel(e.desenlace), clip(e.respuesta, 140)]),
      },
    ],
    notes,
  };
}

const LONG_TEXT = 60;

/** Fallback para tools sin vista propia: nunca devuelve objetos crudos. */
function generic(data: unknown): View {
  const shape = detectShape(data);
  switch (shape.kind) {
    case "empty":
      return { kind: "empty" };
    case "scalar":
      return { kind: "stats", items: [{ label: "Resultado", value: formatValue(shape.value) }] };
    case "bars":
      return {
        kind: "bars",
        bars: shape.rows.map((r) => ({ label: enumLabel(r[shape.label]), value: num(r[shape.value]) })).sort((a, b) => b.value - a.value),
      };
    case "table":
      return {
        kind: "table",
        columns: shape.columns.map(humanizeKey),
        rows: shape.rows.slice(0, 50).map((r) => shape.columns.map((c) => formatValue(r[c], c))),
      };
    case "kv": {
      const notes: string[] = [];
      const items: Stat[] = [];
      for (const [k, v] of shape.entries) {
        if (typeof v === "string" && v.length > LONG_TEXT) notes.push(v);
        else items.push({ label: humanizeKey(k), value: formatValue(v, k) });
      }
      return notes.length === 0 ? { kind: "stats", items } : { kind: "composite", parts: [{ kind: "stats", items }], notes };
    }
  }
}

const VIEWS: Record<string, (d: Obj) => View> = {
  intents,
  pipeline,
  funnel,
  "sessions-active": sessionsActive,
  "handoff-response": handoffResponse,
  latency,
  "handoff-rate": handoffRate,
  errors,
  "ai-runs": aiRuns,
  deliveries,
};

export function toView(widgetId: string, data: unknown): View {
  if (isTodoStub(data)) {
    const reason = typeof data.motivo_bloqueo === "string" ? data.motivo_bloqueo : "Esta métrica todavía no está implementada en n8n.";
    return { kind: "unavailable", reason };
  }
  if (isObj(data) && typeof data.error === "string") return { kind: "failed", message: data.error };
  if (isEmpty(data)) return { kind: "empty" };
  return Object.hasOwn(VIEWS, widgetId) && isObj(data) ? VIEWS[widgetId](data) : generic(data);
}
