import type { AggName, SourceSpec, WidgetInput, WidgetKey } from "./boardTypes";
import { allowedAggs, type Column, type RowSet } from "./rowSets";
export function emptyWidget(): WidgetInput {
  return { title: "Nuevo widget", chart: "bar", range: { kind: "relative", days: 7 }, key: { kind: "time", grain: "day" }, sources: [], layout: { order: 0, span: 1 } };
}
export function nextAlias(sources: SourceSpec[]): string | null {
  for (const a of "abcdef") if (!sources.some((s) => s.alias === a)) return a;
  return null;
}
export function addSource(w: WidgetInput, rs: { tool: string; rowSet: RowSet }): WidgetInput {
  const alias = nextAlias(w.sources);
  if (!alias) return w;
  return { ...w, sources: [...w.sources, { alias, tool: rs.tool, args: {}, rowSet: rs.rowSet.path, measures: [] }] };
}
export const removeSource = (w: WidgetInput, alias: string): WidgetInput => ({ ...w, sources: w.sources.filter((s) => s.alias !== alias) });
export const isSaveable = (w: WidgetInput): boolean => w.title.trim() !== "" && w.sources.length >= 1 && w.sources.every((s) => s.measures.length >= 1);

export function setMeasure(s: SourceSpec, col: Column, agg?: AggName): SourceSpec {
  const star = col.path === "*";
  const allowed: AggName[] = star ? ["count"] : allowedAggs(col);
  const wanted: AggName = star ? "count" : (col.agg ?? (col.additive ? "sum" : "avg"));
  const def = allowed.includes(wanted) ? wanted : (allowed[0] ?? "count");
  const chosen = agg && allowed.includes(agg) ? agg : def;
  const i = s.measures.findIndex((m) => m.path === col.path);
  const measures = i >= 0 ? s.measures.map((m, j) => (j === i ? { ...m, agg: chosen } : m)) : [...s.measures, { path: col.path, agg: chosen }];
  return { ...s, measures };
}
export const removeMeasure = (s: SourceSpec, path: string): SourceSpec => ({ ...s, measures: s.measures.filter((m) => m.path !== path) });
export function keyColumnsFor(rs: RowSet, kind: "time" | "dimension"): Column[] {
  const key = rs.keyColumn?.role === kind ? [rs.keyColumn] : [];
  return [...key, ...rs.columns.filter((c) => c.role === kind && (kind === "time" || !c.pii))];
}
export function defaultKeyFor(rs: RowSet): WidgetKey | null {
  const t = keyColumnsFor(rs, "time")[0];
  if (t) return { kind: "time", grain: t.grain ?? "day" };
  const d = keyColumnsFor(rs, "dimension")[0];
  return d ? { kind: "dimension", by: d.name } : null;
}
