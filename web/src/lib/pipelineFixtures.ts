type J = Record<string, unknown>;
import type { WidgetInput } from "./boardTypes";
import type { ToolInfo } from "./types";
const nul = { type: "null" };
export const num = (x: J = {}): J => ({ anyOf: [{ type: "number" }, nul], ...x });
export const str = (x: J = {}): J => ({ anyOf: [{ type: "string" }, nul], ...x });
export const measureN = (unit: string, x: J = {}): J => num({ "x-role": "measure", "x-unit": unit, ...x });
export const rate = (unit = "pct", agg = "avg"): J => measureN(unit, { "x-agg-default": agg, "x-additive": false });
export const dim = (x: J = {}): J => str({ "x-role": "dimension", ...x });
export const timeS = (x: J = {}): J => str({ "x-role": "time", ...x });
export const objN = (properties: J, x: J = {}): J => ({ anyOf: [{ type: "object", properties, additionalProperties: {} }, nul], ...x });
export const arrN = (id: string, label: string, item: J): J => ({ anyOf: [{ type: "array", items: { type: "object", properties: item, additionalProperties: {} } }, nul], "x-rows": { id, label } });
export const mapN = (id: string, label: string, key: J, value: J): J => ({
  anyOf: [{ type: "object", propertyNames: { type: "string" }, additionalProperties: value }, nul], "x-rows": { id, label }, "x-key": key });
export const recN = (id: string, label: string, properties: J): J => objN(properties, { "x-rows": { id, label } });
export const envSchema = (data: J): J => ({ type: "object", properties: { ok: { type: "boolean" }, data }, additionalProperties: {} });
export const opaqueSchema: J = { type: "object", "x-shape": "opaque", properties: { ok: { type: "boolean" } } };

export const handoffRateSchema = envSchema(recN("resumen", "Resumen", {
  sesiones: measureN("count"),
  tasa_derivacion_pct: rate(),
  por_dia: mapN("por_dia", "Por día", { name: "dia", "x-role": "time", "x-grain": "day", "x-tz": "cdmx" }, { type: "object", properties: { sesiones: measureN("count"), tasa_pct: rate() }, additionalProperties: {} }),
  motivos_de_derivacion: mapN("motivos", "Motivos", { name: "motivo", "x-role": "dimension" }, measureN("count")),
  nota: str(),
}));

export const sessionsActiveSchema = envSchema(objN({
  items: arrN("items", "Sesiones", { etapa: dim(), ultimo_evento_en: timeS(), telefono: dim({ "x-pii": true }) }),
  total: measureN("count"),
}));

export const errorsListSchema = envSchema(objN({
  total: measureN("count"),
  errores: arrN("errores", "Errores", { execution_id: dim(), inicio: timeS(), modo: dim() }),
  por_workflow: mapN("por_workflow", "Por workflow", { name: "workflow", "x-role": "dimension" }, measureN("count")),
  muestra: objN({ parcial: { anyOf: [{ type: "boolean" }, nul], "x-flag": "partial" } }),
}));

export const sentimentTrendSchema = envSchema(objN({
  items: arrN("items", "Sentimiento", { periodo: timeS({ "x-grain": "day", "x-tz": "utc" }), sentimiento: dim(), count: measureN("count") }),
}));
export const funnelSchema = envSchema(recN("funnel", "Embudo", {
  sesiones_totales: measureN("count"), leads_identificados: measureN("count"), tasa_lead_a_registro_pct: rate(), nota: str(),
}));

export const tool = (name: string, outputSchema: J | undefined, over: Partial<ToolInfo> = {}): ToolInfo => ({
  name, domain: name.split("__")[0], description: "", inputSchema: { type: "object", properties: { from: {}, to: {} } },
  ...(outputSchema ? { outputSchema } : {}), readOnly: true, async: false, ...over,
});
export const catalogFor = (...tools: ToolInfo[]): ToolInfo[] => tools;

export const src = (alias: string, toolName: string, rowSet: string, measures: { path: string; agg: string }[], extra: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ alias, tool: toolName, args: {}, rowSet, measures, ...extra });
export const widget = (over: Record<string, unknown> = {}): WidgetInput => ({
  title: "W", chart: "line", range: { kind: "relative", days: 7 }, key: { kind: "time", grain: "day" },
  sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])],
  layout: { order: 0, span: 1 }, ...over,
} as unknown as WidgetInput);
