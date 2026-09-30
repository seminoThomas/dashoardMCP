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

/** "SERVICIO" → "Servicio", "FUERA_DE_TEMA" → "Fuera de tema"; siglas cortas ("FAQ") quedan igual. */
function enumLabel(v: unknown): string {
  if (typeof v !== "string" || v.trim() === "") return "Sin clasificar";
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
  return t.toLocaleString("es-MX", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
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
};

export function toView(widgetId: string, data: unknown): View {
  if (isTodoStub(data)) {
    const reason = typeof data.motivo_bloqueo === "string" ? data.motivo_bloqueo : "Esta métrica todavía no está implementada en n8n.";
    return { kind: "unavailable", reason };
  }
  if (isEmpty(data)) return { kind: "empty" };
  return Object.hasOwn(VIEWS, widgetId) && isObj(data) ? VIEWS[widgetId](data) : generic(data);
}
