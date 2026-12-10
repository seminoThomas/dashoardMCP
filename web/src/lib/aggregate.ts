import type { Column } from "./rowSets";
export type AggName = "sum" | "avg" | "count" | "min" | "max" | "count_distinct";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const present = (v: unknown) => v !== null && v !== undefined && v !== "";

export function aggregateValues(values: unknown[], agg: AggName): number | null {
  if (agg === "count_distinct") return new Set(values.filter(present).map(String)).size;
  const nums = values.filter(isNum);
  if (agg === "count") return nums.length;                 // R-49: números finitos (escenario de la spec)
  if (nums.length === 0) return null;                      // NUNCA 0 para sum/avg/min/max
  switch (agg) {
    case "sum": return nums.reduce((a, b) => a + b, 0);
    case "avg": return nums.reduce((a, b) => a + b, 0) / nums.length;
    case "min": return Math.min(...nums);
    case "max": return Math.max(...nums);
  }
  return null;
}
export function resolveAgg(col: Column | undefined, requested: AggName): { agg: AggName; warning?: "non_additive_agg" } {
  if (col && col.additive === false && requested === "sum") return { agg: "avg", warning: "non_additive_agg" };
  return { agg: requested };
}

export type Row = Record<string, unknown>;
export function aggregateRows(
  rows: Row[], keyOf: (row: Row) => string | null, measures: { path: string; agg: AggName }[],
): { keys: string[]; values: Map<string, Record<string, number | null>>; dropped: number; multi: Record<string, boolean> } {
  const groups = new Map<string, Row[]>();
  let dropped = 0;
  for (const r of rows) {
    const k = keyOf(r);
    if (k === null) { dropped++; continue; }
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(r);
  }
  const values = new Map<string, Record<string, number | null>>();
  const multi: Record<string, boolean> = {};
  for (const [k, g] of groups) {
    const out: Record<string, number | null> = {};
    for (const m of measures) {
      if (g.length > 1) multi[m.path] = true;
      if (m.path === "*") { out[m.path] = m.agg === "count" ? g.length : null; continue; }
      const colValues = g.map((r) => r[m.path]);
      out[m.path] = m.agg === "count" ? colValues.filter(present).length : aggregateValues(colValues, m.agg);
    }
    values.set(k, out);
  }
  return { keys: [...groups.keys()], values, dropped, multi };
}
