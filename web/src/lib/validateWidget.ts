import { LIMITS, type WidgetInput } from "./boardTypes";
import { allowedAggs, contractState, extractRowSets, readRequiresOneOf, resolveKeyColumn } from "./rowSets";
import { toolLabel } from "./toolLabels";
import type { ToolInfo } from "./types";

export type ValidationIssue = {
  code: "no_sources" | "too_many_sources" | "duplicate_alias" | "tool_not_found" | "tool_not_readonly" | "no_contract" | "opaque_tool"
      | "rowset_missing" | "measure_missing" | "key_missing" | "agg_not_allowed" | "no_measures" | "missing_required_args"
      | "pie_needs_dimension" | "unpivot_needs_record" | "pii_dimension";
  severity: "error" | "warning"; path: string; message: string;
};
const OBSOLETE = new Set<ValidationIssue["code"]>(["tool_not_found", "no_contract", "opaque_tool", "rowset_missing", "measure_missing", "key_missing"]);

export function validateWidget(widget: WidgetInput, catalog: ToolInfo[]): { ok: boolean; obsolete: boolean; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const add = (code: ValidationIssue["code"], severity: ValidationIssue["severity"], path: string, message: string) => { issues.push({ code, severity, path, message }); };
  if (widget.sources.length === 0) add("no_sources", "error", "sources", "El widget necesita al menos una fuente.");
  if (widget.sources.length > LIMITS.maxSourcesPerWidget) add("too_many_sources", "error", "sources", `Máximo ${LIMITS.maxSourcesPerWidget} fuentes por widget.`);
  const aliases = new Set<string>();
  const keyResults: { index: number; ok: boolean; path: string; alias: string }[] = [];
  widget.sources.forEach((s, i) => {
    const p = `sources.${i}`;
    if (aliases.has(s.alias)) add("duplicate_alias", "error", `${p}.alias`, `Alias repetido: ${s.alias}`);
    aliases.add(s.alias);
    const info = catalog.find((t) => t.name === s.tool);
    if (!info) return add("tool_not_found", "error", `${p}.tool`, `Los datos «${toolLabel({ name: s.tool })}» no están en el catálogo.`);
    if (!info.readOnly) return add("tool_not_readonly", "error", `${p}.tool`, `Los datos «${toolLabel(info)}» no son de solo lectura.`);
    const st = contractState(info);
    if (!st.buildable) return add(st.reason === "opaque" ? "opaque_tool" : st.reason === "no_rowsets" ? "rowset_missing" : "no_contract", "error", `${p}.tool`, st.message);
    const rs = extractRowSets(info.outputSchema).find((r) => r.path === s.rowSet);
    if (!rs) return add("rowset_missing", "error", `${p}.rowSet`, `El conjunto de filas "${s.rowSet}" ya no existe en el contrato.`);
    if (s.measures.length === 0) add("no_measures", "error", `${p}.measures`, `La fuente ${s.alias} necesita al menos una medida.`);
    s.measures.forEach((m, j) => {
      const mp = `${p}.measures.${j}`;
      if (m.path === "*") { if (m.agg !== "count") add("agg_not_allowed", "error", mp, `"${m.agg}" no aplica a "*".`); return; }
      const col = rs.columns.find((c) => c.path === m.path);
      if (!col) return add("measure_missing", "error", mp, `La columna ${m.path} no existe.`);
      if (s.unpivot && col.role !== "measure") return add("measure_missing", "error", mp, `La columna ${m.path} no es una medida.`);
      if (!allowedAggs(col).includes(m.agg)) add("agg_not_allowed", "error", mp, `"${m.agg}" no aplica a ${m.path}.`);
    });
    const keyCol = s.unpivot ? undefined
      : resolveKeyColumn(rs, widget.key.kind, { keyPath: s.keyPath, by: widget.key.kind === "dimension" ? widget.key.by : undefined });
    const timeOk = widget.key.kind !== "time" || keyCol?.role === "time";
    const hasKey = s.unpivot ? widget.key.kind === "dimension" && widget.key.by === "metrica" : !!keyCol && timeOk;
    keyResults.push({ index: i, ok: hasKey, path: `${p}.keyPath`, alias: s.alias });
    if (widget.key.kind === "dimension" && keyCol?.pii) add("pii_dimension", "warning", `${p}.keyPath`, `La dimensión "${keyCol.label}" contiene datos personales.`);
    if (s.unpivot && rs.kind !== "record") add("unpivot_needs_record", "error", `${p}.unpivot`, `"Despivotar" solo aplica a resúmenes (record).`);
    const required = Array.isArray((info.inputSchema as { required?: unknown }).required) ? ((info.inputSchema as { required: string[] }).required) : [];
    for (const r of required) if (r !== "from" && r !== "to" && (s.args[r] === undefined || s.args[r] === "")) add("missing_required_args", "error", `${p}.args`, `Falta indicar: ${r}`);
    for (const g of readRequiresOneOf(info.outputSchema)) if (!g.some((k) => s.args[k] !== undefined && s.args[k] !== "")) add("missing_required_args", "error", `${p}.args`, `Falta indicar: ${g.join(" o ")}`);
  });
  const anyKey = keyResults.some((k) => k.ok);
  for (const k of keyResults) if (!k.ok) add("key_missing", anyKey ? "warning" : "error", k.path, `La fuente ${k.alias} no tiene la llave elegida.`);
  if (widget.chart === "pie" && widget.key.kind === "time") add("pie_needs_dimension", "warning", "chart", "La torta se lee mejor con una dimensión como llave.");
  return { ok: !issues.some((x) => x.severity === "error"), obsolete: issues.some((x) => x.severity === "error" && OBSOLETE.has(x.code)), issues };
}
