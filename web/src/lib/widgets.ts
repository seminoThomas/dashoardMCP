export type Widget = { id: string; title: string; tool: string; inputs?: string[] };
export type DateRange = { from: string; to: string };

// Orden = prioridad de lectura: primero la operación del bot, después ventas y al final diagnóstico técnico.
export const WIDGETS: Widget[] = [
  { id: "sessions-active", title: "Sesiones activas", tool: "conversations__sessions_active" },
  { id: "intents", title: "Distribución de intenciones", tool: "conversations__intents_distribution" },
  { id: "funnel", title: "Embudo de conversión", tool: "obs__metrics_funnel" },
  { id: "handoff-rate", title: "Derivación a humano", tool: "obs__metrics_handoff_rate" },
  { id: "latency", title: "Tiempo de respuesta del bot", tool: "obs__metrics_latency" },
  { id: "deliveries", title: "Respuestas enviadas", tool: "delivery__deliveries_list" },
  { id: "pipeline", title: "Pipeline de deals", tool: "crm__pipeline_stats" },
  { id: "handoff-response", title: "Tiempo de respuesta de asesores", tool: "handoff__handoffs_response_time" },
  { id: "handoff-stats", title: "Handoffs por motivo", tool: "handoff__handoffs_stats" },
  { id: "handoff-sentiment", title: "Sentimiento en handoffs", tool: "handoff__handoffs_sentiment_trend" },
  { id: "ai-runs", title: "Agentes de IA", tool: "obs__ai_runs" },
  { id: "errors", title: "Errores de workflows", tool: "obs__errors_list" },
  { id: "conversion", title: "Conversión cotización → deal", tool: "obs__metrics_conversion" },
  { id: "flow-health", title: "Salud del workflow", tool: "obs__flow_health", inputs: ["workflow_id"] },
];

export function lastDays(days: number, now: Date = new Date()): DateRange {
  return { from: new Date(now.getTime() - days * 86_400_000).toISOString(), to: now.toISOString() };
}

/** Rango relativo con `to` = próxima frontera de hora UTC ≥ now: misma clave de caché durante toda la hora. */
export function roundedRange(days: number, now: Date = new Date()): DateRange {
  const to = new Date(now.getTime());
  to.setUTCMinutes(0, 0, 0);
  if (to.getTime() < now.getTime()) to.setUTCHours(to.getUTCHours() + 1);
  return { from: new Date(to.getTime() - days * 86_400_000).toISOString(), to: to.toISOString() };
}

type SchemaLike = { properties?: Record<string, unknown> } | undefined;

/** Arma los args de un widget: rango de fechas solo si el schema de la tool lo declara. */
export function buildWidgetArgs(schema: SchemaLike, range: DateRange, extra: Record<string, string> = {}): Record<string, unknown> {
  const props = schema?.properties ?? {};
  const args: Record<string, unknown> = {};
  if ("from" in props) args.from = range.from;
  if ("to" in props) args.to = range.to;
  for (const [key, value] of Object.entries(extra)) {
    const v = value.trim();
    if (v !== "") args[key] = v;
  }
  return args;
}
