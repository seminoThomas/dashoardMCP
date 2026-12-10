import { aggregateRows, resolveAgg, type AggName } from "./aggregate";
import type { WidgetInput } from "./boardTypes";
import { buildChartModel, uniqueSeriesKey, type ChartModel } from "./chartModel";
import { flattenRows, unpivotRows, type Row } from "./flatten";
import { humanizeKey } from "./format";
import { NO_DATA_KEY, outerJoin, type JoinInput, type SeriesMeta, type Warning } from "./join";
import { classifyResult, detectPartial, detectPartialByName, type ResultState } from "./partial";
import { contractState, extractPartialFlags, extractRowSets, resolveKeyColumn, type RowSet } from "./rowSets";
import { pruneEmptyArgs } from "./sourceArgs";
import { bucketTime, grainRank, isFinerThan, type Grain } from "./timeBuckets";
import type { ToolInfo, ToolResult } from "./types";
import { resolveRange } from "./dateRange";
import { buildWidgetArgs } from "./widgets";

export type RunDeps = { catalog: ToolInfo[]; callTool: (tool: string, args: Record<string, unknown>) => Promise<ToolResult>; now?: Date };
export type SourceRunState = { alias: string; state: ResultState | "obsolete"; partial: boolean; rows: number; message?: string };
export type WidgetRun = { model: ChartModel; sources: SourceRunState[]; warnings: Warning[]; fetchedAt: number };

const w = (code: Warning["code"], severity: Warning["severity"], message: string, source?: string): Warning =>
  ({ code, severity, message, ...(source ? { source } : {}) });

const GRAIN_WORD: Record<Grain, string> = { hour: "hora", day: "día", week: "semana" };
const hasLocalOffset = (v: unknown) => typeof v === "string" && /[+-]\d{2}:?\d{2}$/.test(v) && !/[+-]00:?00$/.test(v);

export async function runWidget(widget: WidgetInput, deps: RunDeps): Promise<WidgetRun> {
  const range = resolveRange(widget.range, deps.now);
  const warnings: Warning[] = [];
  const states: SourceRunState[] = new Array(widget.sources.length);
  const inputs: JoinInput[] = [];
  const prepared = widget.sources.map((s) => {
    const info = deps.catalog.find((t) => t.name === s.tool);
    let rs: RowSet | undefined;
    if (info && contractState(info).buildable) { try { rs = extractRowSets(info.outputSchema).find((r) => r.path === s.rowSet); } catch { rs = undefined; } }
    return { s, info, rs };
  });
  const results = await Promise.all(prepared.map(async ({ s, info, rs }): Promise<ToolResult | null> => {
    if (!info || !rs) return null;                                     // obsoleta: no se llama
    try { return await deps.callTool(s.tool, { ...buildWidgetArgs(info.inputSchema, range), ...pruneEmptyArgs(s.args) }); }
    catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
  }));
  const usable: { index: number; s: (typeof prepared)[number]["s"]; info: ToolInfo; rs: RowSet; result: ToolResult }[] = [];
  prepared.forEach(({ s, info, rs }, index) => {
    const result = results[index];
    if (!info || !rs || !result) {
      states[index] = { alias: s.alias, state: "obsolete", partial: false, rows: 0 };
      warnings.push(w("source_failed", "warn", `La fuente ${s.alias} quedó obsoleta: la tool o el contrato cambiaron.`, s.alias));
      return;
    }
    const c = classifyResult(result);
    if (c.state === "ok") { usable.push({ index, s, info, rs, result }); return; }
    states[index] = { alias: s.alias, state: c.state, partial: false, rows: 0, ...(c.message ? { message: c.message } : {}) };
    if (c.state === "failed" || c.state === "data_error") warnings.push(w("source_failed", "warn", `La fuente ${s.alias} falló: ${c.message}`, s.alias));
    else if (c.state === "stub") warnings.push(w("source_stub", "warn", `La fuente ${s.alias} todavía no está implementada.`, s.alias));
    else warnings.push(w("source_empty", "info", `La fuente ${s.alias} no devolvió filas.`, s.alias));
  });

  const key = widget.key;
  const timeGrain = key.kind === "time" ? key.grain : null;
  let usedGrain: Grain | null = timeGrain;
  if (timeGrain) for (const u of usable) {
    if (u.s.unpivot) continue;
    const col = resolveKeyColumn(u.rs, "time", { keyPath: u.s.keyPath });
    if (col?.grain && isFinerThan(timeGrain, col.grain)) {
      warnings.push(w("finer_than_source", "warn", `La fuente ${u.s.alias} ya viene agrupada por ${GRAIN_WORD[col.grain]}: no se puede abrir por ${GRAIN_WORD[timeGrain]}.`, u.s.alias));
      if (grainRank(col.grain) > grainRank(usedGrain!)) usedGrain = col.grain;       // R-36: todas al grano más grueso
    }
  }
  const keyLabel = key.kind === "time" ? GRAIN_WORD[usedGrain!] : key.by;
  const prefix = widget.sources.length > 1;
  const usedKeys = new Set<string>();                                  // BAJO-02: claves de serie únicas en todo el widget

  for (const u of usable) {
    const { s, rs, result, index } = u;
    const flags = extractPartialFlags(u.info.outputSchema);
    const partial = flags.length ? detectPartial(result.data, flags) : detectPartialByName(result.data);
    const rows: Row[] = flattenRows(result, rs);
    if (rows.length === 0) { states[index] = { alias: s.alias, state: "empty", partial, rows: 0 }; warnings.push(w("source_empty", "info", `La fuente ${s.alias} no devolvió filas.`, s.alias)); continue; }
    states[index] = { alias: s.alias, state: "ok", partial, rows: rows.length };

    if (s.unpivot) {
      const paths = s.measures.map((m) => m.path);
      const urows: Row[] = unpivotRows(rows[0], rs.columns, paths);
      const units = paths.map((p) => rs.columns.find((c) => c.path === p)?.unit);
      const unit = units.every((x) => x === units[0]) ? units[0] : undefined;                 // R-47
      const series: SeriesMeta = { key: uniqueSeriesKey(s.alias, "valor", usedKeys), alias: s.alias, path: "valor", label: `${prefix ? `${s.alias} · ` : ""}Valor`,
        ...(unit ? { unit } : {}), additive: unit === "count" || unit === "mxn" };
      const agg = aggregateRows(urows, (r) => String(r.metrica), [{ path: "valor", agg: "sum" }]);
      const hasKey = key.kind === "dimension" && key.by === "metrica";
      inputs.push({ alias: s.alias, hasKey, keys: hasKey ? agg.keys : [], values: hasKey ? agg.values : new Map(), series: [series], partial });
      continue;
    }
    const built = s.measures.map((m) => {
      const col = m.path === "*" ? undefined : rs.columns.find((c) => c.path === m.path);
      const r: { agg: AggName; warning?: "non_additive_agg" } = m.path === "*" ? { agg: m.agg } : resolveAgg(col, m.agg);
      const label = m.label ?? (m.path === "*" ? "Filas" : col?.label ?? humanizeKey(m.path));
      if (r.warning) warnings.push(w("non_additive_agg", "info", `La medida "${label}" es una tasa: se usó promedio en lugar de suma.`, s.alias));
      const counting = r.agg === "count" || r.agg === "count_distinct";
      const series: SeriesMeta = {
        key: uniqueSeriesKey(s.alias, m.path, usedKeys), alias: s.alias, path: m.path, label: `${prefix ? `${s.alias} · ` : ""}${label}`,
        ...(counting ? { unit: "count" as const } : col?.unit ? { unit: col.unit } : {}),
        additive: counting || r.agg === "sum",
      };
      return { m, col, agg: r.agg, series };
    });
    const series = built.map((b) => b.series);
    const keyCol = resolveKeyColumn(rs, key.kind, { keyPath: s.keyPath, by: key.kind === "dimension" ? key.by : undefined });
    if (!keyCol || (key.kind === "time" && keyCol.role !== "time")) { inputs.push({ alias: s.alias, hasKey: false, keys: [], values: new Map(), series, partial }); continue; }
    const keyOf = timeGrain
      ? (r: Row) => bucketTime(r[keyCol.path], usedGrain!)
      : (r: Row) => { const v = r[keyCol.path]; return v === null || v === undefined || v === "" ? NO_DATA_KEY : String(v); };
    const agg = aggregateRows(rows, keyOf, built.map((b) => ({ path: b.m.path, agg: b.agg })));
    if (agg.dropped > 0) warnings.push(w("dropped_no_key", "info", `Se descartaron ${agg.dropped} filas de ${s.alias} sin ${keyLabel}.`, s.alias));
    for (const b of built) if (agg.multi[b.m.path] && b.agg === "avg" && b.col && !b.col.additive) b.series.approx = true;
    if (timeGrain && keyCol.tz === "utc" && (usedGrain === "day" || usedGrain === "week") && rows.some((r) => hasLocalOffset(r[keyCol.path])))
      warnings.push(w("utc_bucket_shift", "warn", `La fuente ${s.alias} agrupa en UTC pero sus fechas llegan en hora de CDMX: el día puede estar corrido.`, s.alias));
    inputs.push({ alias: s.alias, hasKey: true, keys: agg.keys, values: agg.values, series, ...(timeGrain ? { tz: keyCol.tz ?? "cdmx" } : {}), partial });
  }
  const joined = outerJoin(inputs, { keyKind: key.kind, keyLabel, ...(usedGrain ? { grain: usedGrain } : {}) });
  const model = buildChartModel(joined, widget.chart);
  return { model, sources: states, warnings: [...warnings, ...model.warnings], fetchedAt: (deps.now ?? new Date()).getTime() };
}
