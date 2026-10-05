import { allowedAggs, extractRowSets, readRequiresOneOf, type Column, type RowSet } from "../lib/rowSets";
import { fieldsFromSchema } from "../lib/schemaForm";
import { keyColumnsFor, removeMeasure, setMeasure } from "../lib/widgetDraft";
import type { AggName, SourceSpec, WidgetInput } from "../lib/boardTypes";
import type { Catalog } from "../lib/types";
import { SourcePicker } from "./SourcePicker";

const safeRowSets = (schema: Record<string, unknown> | undefined): RowSet[] => {
  try { return extractRowSets(schema); } catch { return []; }
};

const defaultColumn = (path: string): Column => ({ path, name: path.split(".").pop() ?? path, label: path, role: path === "*" ? null : "measure", additive: path !== "*", numericString: false, pii: false });

/** Fuente por defecto al elegir una tool: primer row set, y una medida inicial si hay. */
export function defaultSource(alias: string, tool: string, rs: RowSet | undefined): SourceSpec {
  const base: SourceSpec = { alias, tool, args: {}, rowSet: rs?.path ?? "data", measures: [] };
  if (!rs) return base;
  const measure = rs.columns.find((c) => c.role === "measure");
  return measure ? setMeasure(base, measure) : setMeasure(base, defaultColumn("*"), "count");
}

export function SourceEditor({
  widget, source, catalog, onChange, onRemove,
}: {
  widget: WidgetInput;
  source: SourceSpec;
  catalog: Catalog;
  onChange: (source: SourceSpec) => void;
  onRemove: () => void;
}) {
  const info = catalog.tools.find((t) => t.name === source.tool);
  const rowSets = info?.outputSchema ? safeRowSets(info.outputSchema) : [];
  const rs = rowSets.find((r) => r.path === source.rowSet);
  const keyCols = rs ? keyColumnsFor(rs, widget.key.kind) : [];
  const measureCols = rs ? rs.columns.filter((c) => c.role === "measure") : [];
  const countCols = rs ? rs.columns.filter((c) => c.role === "dimension" || c.role === "time") : [];
  const requiredArgs = new Set([
    ...(Array.isArray((info?.inputSchema as { required?: unknown } | undefined)?.required) ? ((info!.inputSchema as { required: string[] }).required) : []),
    ...readRequiresOneOf(info?.outputSchema).flat(),
  ]);
  const argFields = info ? fieldsFromSchema(info.inputSchema as never).filter((f) => f.name !== "from" && f.name !== "to") : [];

  const pickTool = (tool: string) => {
    const next = catalog.tools.find((t) => t.name === tool);
    const sets = next?.outputSchema ? safeRowSets(next.outputSchema) : [];
    onChange(defaultSource(source.alias, tool, sets[0]));
  };
  const pickRowSet = (path: string) => {
    const nextRs = rowSets.find((r) => r.path === path);
    onChange({ ...source, rowSet: path, measures: [], keyPath: undefined, unpivot: undefined, args: {}, ...(nextRs ? { measures: (defaultSource(source.alias, source.tool, nextRs).measures) } : {}) });
  };
  const setArg = (name: string, value: string) => onChange({ ...source, args: { ...source.args, [name]: value } });
  const addMeasure = (path: string) => {
    const col = path === "*" ? defaultColumn("*") : (rs?.columns.find((c) => c.path === path) ?? defaultColumn(path));
    onChange(setMeasure(source, col, path === "*" ? "count" : undefined));
  };

  return (
    <div className="source-card">
      <SourcePicker catalog={catalog} value={source.tool} onPick={pickTool} />

      {rs && (
        <div className="field">
          <label>Conjunto de filas</label>
          <select value={source.rowSet} onChange={(e) => pickRowSet(e.target.value)}>
            {rowSets.map((r) => <option key={r.path} value={r.path}>{r.label}</option>)}
          </select>
        </div>
      )}

      {rs && (
        <div className="field">
          <label>Columna llave (vacío = automática)</label>
          <select value={source.keyPath ?? ""} onChange={(e) => onChange({ ...source, keyPath: e.target.value || undefined })}>
            <option value="">Automática</option>
            {keyCols.map((c) => <option key={c.path} value={c.path}>{c.label}</option>)}
          </select>
        </div>
      )}

      {rs?.kind === "record" && (
        <label>
          <input type="checkbox" checked={!!source.unpivot} onChange={(e) => onChange({ ...source, unpivot: e.target.checked })} /> Despivotar medidas (una barra por medida)
        </label>
      )}

      {rs && (
        <fieldset>
          <legend>Medidas</legend>
          {source.measures.map((m, i) => {
            const col = m.path === "*" ? defaultColumn("*") : rs.columns.find((c) => c.path === m.path);
            const aggs: AggName[] = m.path === "*" ? ["count"] : col ? allowedAggs(col) : [];
            return (
              <div className="measure-row" key={i}>
                <select value={m.path} onChange={(e) => { const removed = removeMeasure(source, m.path); onChange(setMeasure(removed, e.target.value === "*" ? defaultColumn("*") : (rs.columns.find((c) => c.path === e.target.value) ?? defaultColumn(e.target.value)), e.target.value === "*" ? "count" : undefined)); }}>
                  {measureCols.map((c) => <option key={c.path} value={c.path}>{c.label}{c.pii ? " (datos personales)" : ""}</option>)}
                  {countCols.length > 0 && <option value="*">Filas (*)</option>}
                </select>
                <select value={m.agg} onChange={(e) => onChange(setMeasure(source, col ?? defaultColumn(m.path), e.target.value as AggName))}>
                  {aggs.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
                <input placeholder="Etiqueta (opcional)" value={m.label ?? ""} onChange={(e) => onChange({ ...source, measures: source.measures.map((x, j) => (j === i ? { ...x, label: e.target.value || undefined } : x)) })} />
                <button type="button" className="btn" onClick={() => onChange(removeMeasure(source, m.path))}>Quitar</button>
              </div>
            );
          })}
          <button type="button" className="btn" disabled={measureCols.length === 0} onClick={() => onChange(setMeasure(source, measureCols[0]))}>Agregar medida</button>
        </fieldset>
      )}

      {argFields.length > 0 && (
        <fieldset>
          <legend>Parámetros</legend>
          {argFields.map((f) => (
            <div className="field" key={f.name}>
              <label htmlFor={`arg-${source.alias}-${f.name}`}>{f.label}{requiredArgs.has(f.name) ? " *" : ""}</label>
              <input id={`arg-${source.alias}-${f.name}`} value={String(source.args[f.name] ?? "")} onChange={(e) => setArg(f.name, e.target.value)} />
            </div>
          ))}
          <p className="note">El tablero es compartido: no pongas datos de clientes en los parámetros.</p>
        </fieldset>
      )}

      <button type="button" className="btn" onClick={onRemove}>Quitar fuente</button>
    </div>
  );
}
