import type { SourceSpec, WidgetInput } from "./boardTypes";
import type { RowSet } from "./rowSets";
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
