export type Widget = { id: string; title: string; tool: string; inputs?: string[] };
export type DateRange = { from: string; to: string };

export const WIDGETS: Widget[] = [
  { id: "funnel", title: "Embudo de conversión", tool: "obs__metrics_funnel" },
  { id: "conversion", title: "Conversión cotización → deal", tool: "obs__metrics_conversion" },
  { id: "latency", title: "Latencia por etapa", tool: "obs__metrics_latency" },
  { id: "errors", title: "Errores de workflows", tool: "obs__errors_list" },
  { id: "flow-health", title: "Salud del workflow", tool: "obs__flow_health", inputs: ["workflow_id"] },
  { id: "handoff-stats", title: "Handoffs por motivo", tool: "handoff__handoffs_stats" },
  { id: "handoff-response", title: "Tiempo de respuesta de handoffs", tool: "handoff__handoffs_response_time" },
  { id: "handoff-sentiment", title: "Sentimiento en handoffs", tool: "handoff__handoffs_sentiment_trend" },
  { id: "sessions-active", title: "Sesiones activas", tool: "conversations__sessions_active" },
  { id: "intents", title: "Distribución de intenciones", tool: "conversations__intents_distribution" },
  { id: "pipeline", title: "Pipeline de deals", tool: "crm__pipeline_stats" },
];

export function lastDays(days: number, now: Date = new Date()): DateRange {
  return { from: new Date(now.getTime() - days * 86_400_000).toISOString(), to: now.toISOString() };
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
