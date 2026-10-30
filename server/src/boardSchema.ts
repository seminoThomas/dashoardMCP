import { z } from "zod";
import { LIMITS } from "./boardLimits.js";
import { isRealDay, validateAbsoluteRange } from "./dateRange.js";
export { LIMITS };

const trimmed = (max: number) => z.string().trim().min(1).max(max);
export const chartTypeSchema = z.enum(["bar", "line", "pie", "table"]);
export const aggSchema = z.enum(["sum", "avg", "count", "min", "max", "count_distinct"]);
export const grainSchema = z.enum(["hour", "day", "week"]);

export const measureSpecSchema = z
  .object({ path: z.string().min(1).max(200), agg: aggSchema, label: trimmed(LIMITS.maxLabelLen).optional() })
  .superRefine((m, ctx) => {
    if (m.path === "*" && m.agg !== "count") ctx.addIssue({ code: "custom", path: ["agg"], message: '"*" solo se puede usar con agg "count"' });
  });

const argsSchema = z.record(z.unknown()).superRefine((a, ctx) => {
  if ("from" in a || "to" in a) ctx.addIssue({ code: "custom", message: "args no puede incluir from/to: el rango lo define el widget" });
  if (JSON.stringify(a).length > LIMITS.maxArgsBytes) ctx.addIssue({ code: "custom", message: `args supera el máximo de ${LIMITS.maxArgsBytes} caracteres` });
}).default({});

export const sourceSpecSchema = z
  .object({
    alias: z.string().regex(/^[a-z][a-z0-9_]{0,11}$/),
    tool: z.string().regex(/^[a-z0-9]+__[a-z0-9_]+$/),
    args: argsSchema,
    rowSet: z.string().regex(/^data(\.[A-Za-z0-9_]+)*$/),
    keyPath: z.string().min(1).max(200).optional(),
    unpivot: z.boolean().optional(),
    measures: z.array(measureSpecSchema).min(1).max(LIMITS.maxMeasuresPerSource),
  })
  .superRefine((s, ctx) => {
    const seen = new Set<string>();
    s.measures.forEach((m, i) => {
      if (seen.has(m.path)) ctx.addIssue({ code: "custom", path: ["measures", i, "path"], message: `medida repetida: ${m.path}` });
      seen.add(m.path);
    });
  });

export const keySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("time"), grain: grainSchema }),
  z.object({ kind: z.literal("dimension"), by: trimmed(60) }),
]);
const relativeRangeSchema = z.object({ kind: z.literal("relative"), days: z.number().int().min(1).max(90) });
const absoluteRangeSchema = z.object({
  kind: z.literal("absolute"),
  from: z.string().refine(isRealDay, "La fecha «Desde» no es válida. Usá el formato AAAA-MM-DD."),
  to: z.string().refine(isRealDay, "La fecha «Hasta» no es válida. Usá el formato AAAA-MM-DD."),
});
export const rangeSchema = z.discriminatedUnion("kind", [relativeRangeSchema, absoluteRangeSchema]).superRefine((r, ctx) => {
  if (r.kind !== "absolute" || !isRealDay(r.from) || !isRealDay(r.to)) return;     // formato: ya lo reportan los campos
  const msg = validateAbsoluteRange(r.from, r.to);
  if (msg) ctx.addIssue({ code: "custom", path: ["to"], message: msg });
});
export const layoutSchema = z.object({ order: z.number().int().min(0), span: z.union([z.literal(1), z.literal(2)]) });

const widgetId = z.string().regex(/^w_[0-9a-f]{8}$/);
const boardId = z.string().regex(/^b_[0-9a-f]{8}$/);

export const widgetInputSchema = z
  .object({
    id: widgetId.optional(),                       // el servidor asigna los faltantes
    title: trimmed(LIMITS.maxTitleLen),
    chart: chartTypeSchema,
    range: rangeSchema,
    key: keySchema,
    sources: z.array(sourceSpecSchema).min(1).max(LIMITS.maxSourcesPerWidget),
    layout: layoutSchema,
  })
  .superRefine((w, ctx) => {
    const seen = new Set<string>();
    w.sources.forEach((s, i) => {
      if (seen.has(s.alias)) ctx.addIssue({ code: "custom", path: ["sources", i, "alias"], message: `alias duplicado: ${s.alias}` });
      seen.add(s.alias);
    });
  });
export const widgetSchema = widgetInputSchema.and(z.object({ id: widgetId }));   // widget ya guardado: id obligatorio

export const boardInputSchema = z
  .object({ name: trimmed(LIMITS.maxNameLen), widgets: z.array(widgetInputSchema).max(LIMITS.maxWidgetsPerBoard).default([]) })
  .superRefine((b, ctx) => {
    const seen = new Set<string>();
    b.widgets.forEach((w, i) => {
      if (w.id && seen.has(w.id)) ctx.addIssue({ code: "custom", path: ["widgets", i, "id"], message: `id de widget duplicado: ${w.id}` });
      if (w.id) seen.add(w.id);
    });
  });
export const boardSchema = z.object({
  id: boardId, name: trimmed(LIMITS.maxNameLen), version: z.number().int().min(1),
  createdAt: z.string(), updatedAt: z.string(),
  widgets: z.array(widgetSchema).max(LIMITS.maxWidgetsPerBoard),
});
export const boardsFileSchema = z.object({ schemaVersion: z.literal(1), boards: z.array(boardSchema).max(LIMITS.maxBoards) });

export type ChartType = z.infer<typeof chartTypeSchema>;
export type AggName = z.infer<typeof aggSchema>;
export type GrainName = z.infer<typeof grainSchema>;
export type MeasureSpec = z.infer<typeof measureSpecSchema>;
export type SourceSpec = z.infer<typeof sourceSpecSchema>;
export type WidgetKey = z.infer<typeof keySchema>;
export type WidgetInput = z.infer<typeof widgetInputSchema>;
export type WidgetConfig = z.infer<typeof widgetSchema>;
export type BoardInput = z.infer<typeof boardInputSchema>;
export type Board = z.infer<typeof boardSchema>;
export type BoardsFile = z.infer<typeof boardsFileSchema>;
export type BoardSummary = { id: string; name: string; version: number; updatedAt: string; widgetCount: number };
