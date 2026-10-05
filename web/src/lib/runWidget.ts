import type { WidgetInput } from "./boardTypes";
import { buildChartModel, type ChartModel } from "./chartModel";
import { outerJoin, type JoinInput, type Warning } from "./join";
import { classifyResult, type ResultState } from "./partial";
import { contractState, extractRowSets, type RowSet } from "./rowSets";
import type { ToolInfo, ToolResult } from "./types";
import { buildWidgetArgs, roundedRange } from "./widgets";

export type RunDeps = { catalog: ToolInfo[]; callTool: (tool: string, args: Record<string, unknown>) => Promise<ToolResult>; now?: Date };
export type SourceRunState = { alias: string; state: ResultState | "obsolete"; partial: boolean; rows: number; message?: string };
export type WidgetRun = { model: ChartModel; sources: SourceRunState[]; warnings: Warning[]; fetchedAt: number };

const w = (code: Warning["code"], severity: Warning["severity"], message: string, source?: string): Warning =>
  ({ code, severity, message, ...(source ? { source } : {}) });

export async function runWidget(widget: WidgetInput, deps: RunDeps): Promise<WidgetRun> {
  const range = roundedRange(widget.range.days, deps.now);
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
    try { return await deps.callTool(s.tool, { ...buildWidgetArgs(info.inputSchema, range), ...s.args }); }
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
  void usable; // L3-23: por cada `usable` → aplanar, llave, agregar → inputs/states/warnings
  const key = widget.key;
  const keyKind = key.kind;
  const joined = outerJoin(inputs, { keyKind, keyLabel: keyKind === "time" ? "día" : key.by, ...(keyKind === "time" ? { grain: key.grain } : {}) });
  const model = buildChartModel(joined, widget.chart);
  return { model, sources: states, warnings: [...warnings, ...model.warnings], fetchedAt: (deps.now ?? new Date()).getTime() };
}
