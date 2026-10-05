import type { ChartType } from "./boardTypes";
import type { JoinedTable, Warning } from "./join";
import type { Unit } from "./rowSets";
import { formatBucket } from "./timeBuckets";

export const seriesKey = (alias: string, path: string): string => `${alias}__${path.replace(/[^A-Za-z0-9_]/g, "_")}`;
type Cell = string | number | null;
export type SeriesView = { key: string; label: string; unit?: Unit; axis: "left" | "right"; alias: string };
export type ChartModel =
  | { kind: "cartesian"; type: "bar" | "line"; xLabel: string; data: Array<Record<string, Cell>>; series: SeriesView[];
      axes: { left: { unit?: Unit }; right?: { unit?: Unit } }; warnings: Warning[] }
  | { kind: "pie"; data: Array<{ name: string; value: number }>; unit?: Unit; warnings: Warning[] }
  | { kind: "table"; columns: Array<{ key: string; label: string; unit?: Unit }>; rows: Array<Record<string, Cell>>; truncated: boolean; warnings: Warning[] }
  | { kind: "empty"; reason: "no_rows" | "no_series"; warnings: Warning[] };

export function buildChartModel(joined: JoinedTable, chart: ChartType, opts: { maxPieSlices?: number; maxCategories?: number; maxTableRows?: number } = {}): ChartModel {
  const warnings: Warning[] = [...joined.warnings];
  if (joined.rows.length === 0) return { kind: "empty", reason: "no_rows", warnings };
  if (joined.series.length === 0) return { kind: "empty", reason: "no_series", warnings };
  const grain = joined.grain ?? "day";
  const xOf = (key: string) => (joined.keyKind === "time" ? formatBucket(key, grain) : key);
  const toRow = (r: JoinedTable["rows"][number]): Record<string, Cell> => ({ x: xOf(r.key), ...r.values });
  if (chart === "pie") return buildPie(joined, warnings, opts, xOf);       // L3-16
  if (chart === "table") return buildTable(joined, warnings, opts, toRow); // L3-16
  // cartesian (bar | line)
  const units: Unit[] = [];
  for (const s of joined.series) if (s.unit && !units.includes(s.unit)) units.push(s.unit);
  const axisOf = (u?: Unit): "left" | "right" => (u === undefined || units.indexOf(u) === 0 ? "left" : "right");
  let rows = joined.rows;
  const max = opts.maxCategories ?? 30;
  if (joined.keyKind === "dimension" && rows.length > max) {
    warnings.push({ code: "truncated_keys", severity: "warn", message: `Se muestran las primeras ${max} de ${rows.length} categorías.` });
    rows = rows.slice(0, max);
  }
  return {
    kind: "cartesian", type: chart, xLabel: joined.keyLabel, data: rows.map(toRow),
    series: joined.series.map((s) => ({ key: s.key, label: s.label, ...(s.unit ? { unit: s.unit } : {}), axis: axisOf(s.unit), alias: s.alias })),
    axes: { left: { ...(units[0] ? { unit: units[0] } : {}) }, ...(units.length > 1 ? { right: { unit: units[1] } } : {}) },
    warnings,
  };
}

function buildPie(_joined: JoinedTable, warnings: Warning[], _opts: { maxPieSlices?: number }, _xOf: (k: string) => string): ChartModel {
  return { kind: "empty", reason: "no_rows", warnings };
}
function buildTable(_joined: JoinedTable, warnings: Warning[], _opts: { maxTableRows?: number }, _toRow: (r: JoinedTable["rows"][number]) => Record<string, Cell>): ChartModel {
  return { kind: "empty", reason: "no_rows", warnings };
}
