import { LIMITS, type WidgetInput } from "./boardTypes";
import { allowedAggs, contractState, extractRowSets } from "./rowSets";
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
  widget.sources.forEach((s, i) => {
    const p = `sources.${i}`;
    if (aliases.has(s.alias)) add("duplicate_alias", "error", `${p}.alias`, `Alias repetido: ${s.alias}`);
    aliases.add(s.alias);
    const info = catalog.find((t) => t.name === s.tool);
    if (!info) return add("tool_not_found", "error", `${p}.tool`, `La tool ${s.tool} no está en el catálogo.`);
    if (!info.readOnly) return add("tool_not_readonly", "error", `${p}.tool`, `La tool ${s.tool} no es de solo lectura.`);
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
      if (!allowedAggs(col).includes(m.agg)) add("agg_not_allowed", "error", mp, `"${m.agg}" no aplica a ${m.path}.`);
    });
    // L3-20: llave, args requeridos, unpivot
  });
  // L3-20: pie / key_missing global
  return { ok: !issues.some((x) => x.severity === "error"), obsolete: issues.some((x) => OBSOLETE.has(x.code)), issues };
}
