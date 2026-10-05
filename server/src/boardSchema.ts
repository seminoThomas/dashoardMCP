import { z } from "zod";
import { LIMITS } from "./boardLimits.js";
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
export const rangeSchema = z.object({ kind: z.literal("relative"), days: z.number().int().min(1).max(90) });
export const layoutSchema = z.object({ order: z.number().int().min(0), span: z.union([z.literal(1), z.literal(2)]) });
