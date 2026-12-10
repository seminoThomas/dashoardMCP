import { useEffect, useState } from "react";
import { setSourceArg } from "../lib/sourceArgs";
import { allowedAggs, extractRowSets, readRequiresOneOf, type Column, type RowSet } from "../lib/rowSets";
import { fieldsFromSchema } from "../lib/schemaForm";
import { keyColumnsFor, removeMeasure, setMeasure } from "../lib/widgetDraft";
import { AGG_OPTIONS, FIELD_HELP, aggLabel, helpId } from "../lib/fieldHelp";
import { humanizeKey } from "../lib/format";
import { toolLabel } from "../lib/toolLabels";
import type { AggName, SourceSpec, WidgetInput } from "../lib/boardTypes";
import type { Catalog } from "../lib/types";
import { Hint } from "./FieldHint";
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
  widget, source, catalog, onChange, onRemove, onArgErrors,
}: {
  widget: WidgetInput;
  source: SourceSpec;
  catalog: Catalog;
  onChange: (source: SourceSpec) => void;
  onRemove: () => void;
  /** Avisa si esta fuente tiene argumentos inválidos pendientes (el editor bloquea "Guardar widget" mientras tanto). */
  onArgErrors?: (alias: string, hasErrors: boolean) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});     // texto tal cual lo tipea el usuario
  const [argErrors, setArgErrors] = useState<Record<string, string>>({});
  const hasArgErrors = Object.keys(argErrors).length > 0;
  const alias = source.alias;
  useEffect(() => {
    onArgErrors?.(alias, hasArgErrors);
    return () => onArgErrors?.(alias, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alias, hasArgErrors]);
  const info = catalog.tools.find((t) => t.name === source.tool);
  const rowSets = info?.outputSchema ? safeRowSets(info.outputSchema) : [];
  const rs = rowSets.find((r) => r.path === source.rowSet);
  const keyCols = rs ? keyColumnsFor(rs, widget.key.kind) : [];
  const measureCols = rs ? rs.columns.filter((c) => c.role === "measure") : [];
  const requiredArgs = new Set([
    ...(Array.isArray((info?.inputSchema as { required?: unknown } | undefined)?.required) ? ((info!.inputSchema as { required: string[] }).required) : []),
    ...readRequiresOneOf(info?.outputSchema).flat(),
  ]);
  const argFields = info ? fieldsFromSchema(info.inputSchema as never).filter((f) => f.name !== "from" && f.name !== "to") : [];

  const resetDrafts = () => { setDrafts({}); setArgErrors({}); };
  const pickTool = (tool: string) => {
    resetDrafts();
    const next = catalog.tools.find((t) => t.name === tool);
    const sets = next?.outputSchema ? safeRowSets(next.outputSchema) : [];
    onChange(defaultSource(source.alias, tool, sets[0]));
  };
  const pickRowSet = (path: string) => {
    resetDrafts();
    const nextRs = rowSets.find((r) => r.path === path);
    onChange({ ...source, rowSet: path, measures: nextRs ? defaultSource(source.alias, source.tool, nextRs).measures : [], keyPath: undefined, unpivot: undefined, args: {} });
  };
  const setArg = (name: string, value: string | boolean) => {
    const r = setSourceArg(argFields, source.args, name, value);
    setDrafts((d) => ({ ...d, [name]: typeof value === "string" ? value : "" }));
    setArgErrors((e) => { const { [name]: _drop, ...rest } = e; return r.error ? { ...rest, [name]: r.error } : rest; });
    if (r.args !== source.args) onChange({ ...source, args: r.args });   // inválido: setSourceArg devuelve los mismos args
  };
  const addMeasure = (path: string) => {
    const col = path === "*" ? defaultColumn("*") : (rs?.columns.find((c) => c.path === path) ?? defaultColumn(path));
    onChange(setMeasure(source, col, path === "*" ? "count" : undefined));
  };

  return (
    <div className="source-card">
      <div className="source-head">
        <span className="badge source-alias">{source.alias}</span>
        <span className="source-tool muted" title={source.tool || undefined}>{source.tool ? toolLabel(info ?? { name: source.tool }) : "Sin datos elegidos"}</span>
        <span className="spacer" />
        <button type="button" className="btn secondary sm" onClick={onRemove}>Quitar</button>
      </div>

      <SourcePicker catalog={catalog} value={source.tool} onPick={pickTool} alias={alias} />

      {(rowSets.length > 0 || rs) && (
        <div className="fields">
          <div className="field"><label htmlFor={`rs-${alias}`}>{FIELD_HELP["source.rowSet"].label}</label>
            <select id={`rs-${alias}`} aria-describedby={helpId("source.rowSet", alias)} value={source.rowSet} onChange={(e) => pickRowSet(e.target.value)}>
              {rowSets.map((r) => <option key={r.path} value={r.path}>{r.label}</option>)}
            </select>
            <Hint field="source.rowSet" suffix={alias} />
          </div>
          <div className="field"><label htmlFor={`key-${alias}`}>{FIELD_HELP["source.keyPath"].label}</label>
            <select id={`key-${alias}`} aria-describedby={helpId("source.keyPath", alias)} value={source.keyPath ?? ""} onChange={(e) => onChange({ ...source, keyPath: e.target.value || undefined })}>
              <option value="">Automática</option>
              {keyCols.map((c) => <option key={c.path} value={c.path}>{c.label}</option>)}
            </select>
            <Hint field="source.keyPath" suffix={alias} />
          </div>
        </div>
      )}

      {rs?.kind === "record" && (
        <div className="field">
          <label className="check" htmlFor={`unpivot-${alias}`}>
            <input id={`unpivot-${alias}`} type="checkbox" aria-describedby={helpId("source.unpivot", alias)} checked={!!source.unpivot} onChange={(e) => onChange({ ...source, unpivot: e.target.checked })} /> {FIELD_HELP["source.unpivot"].label} (una barra por medida)
          </label>
          <Hint field="source.unpivot" suffix={alias} />
        </div>
      )}

      {rs && (
        <fieldset aria-describedby={helpId("source.measures", alias)}>
          <legend>{FIELD_HELP["source.measures"].label}</legend>
          <Hint field="source.measures" suffix={alias} />
          {source.measures.length > 0 && <p className="hint"><strong>{FIELD_HELP["source.measureAgg"].label}:</strong> {FIELD_HELP["source.measureAgg"].hint} <strong>{FIELD_HELP["source.measureLabel"].label}:</strong> {FIELD_HELP["source.measureLabel"].hint}</p>}
          {source.measures.length === 0 && <p className="muted">Agregá al menos una medida para que haya algo que graficar.</p>}
          {source.measures.map((m, i) => {
            const col = m.path === "*" ? defaultColumn("*") : rs.columns.find((c) => c.path === m.path);
            const aggs: AggName[] = m.path === "*" ? ["count"] : col ? allowedAggs(col) : [];
            return (
              <div className="measure-row" key={i}>
                <select aria-label={FIELD_HELP["source.measureColumn"].label} title={FIELD_HELP["source.measureColumn"].hint} value={m.path} onChange={(e) => { const removed = removeMeasure(source, m.path); onChange(setMeasure(removed, e.target.value === "*" ? defaultColumn("*") : (rs.columns.find((c) => c.path === e.target.value) ?? defaultColumn(e.target.value)), e.target.value === "*" ? "count" : undefined)); }}>
                  {measureCols.map((c) => <option key={c.path} value={c.path}>{c.label}{c.pii ? " (datos personales)" : ""}</option>)}
                  <option value="*">Filas (*)</option>
                </select>
                <select aria-label={FIELD_HELP["source.measureAgg"].label} title={FIELD_HELP["source.measureAgg"].hint} value={m.agg} onChange={(e) => onChange(setMeasure(source, col ?? defaultColumn(m.path), e.target.value as AggName))}>
                  {aggs.map((a) => <option key={a} value={a} title={AGG_OPTIONS.find((o) => o.value === a)?.hint}>{aggLabel(a)}</option>)}
                </select>
                <input aria-label={FIELD_HELP["source.measureLabel"].label} title={FIELD_HELP["source.measureLabel"].hint} placeholder="Etiqueta (opcional)" value={m.label ?? ""} onChange={(e) => onChange({ ...source, measures: source.measures.map((x, j) => (j === i ? { ...x, label: e.target.value || undefined } : x)) })} />
                <button type="button" className="btn secondary" onClick={() => onChange(removeMeasure(source, m.path))}>Quitar</button>
              </div>
            );
          })}
          <div className="measure-add">
            <select aria-label="Agregar medida" value="" onChange={(e) => { if (e.target.value) addMeasure(e.target.value); }}>
              <option value="">+ Agregar medida…</option>
              {measureCols.map((c) => <option key={c.path} value={c.path}>{c.label}{c.pii ? " (datos personales)" : ""}</option>)}
              <option value="*">Filas (*)</option>
            </select>
          </div>
        </fieldset>
      )}

      {argFields.length > 0 && (
        <fieldset>
          <legend>{FIELD_HELP["source.args"].label}</legend>
          <Hint field="source.args" suffix={alias} />
          <div className="fields">
            {argFields.map((f) => {
              const id = `arg-${source.alias}-${f.name}`;
              const text = drafts[f.name] ?? (source.args[f.name] === undefined || source.args[f.name] === null ? "" : typeof source.args[f.name] === "object" ? JSON.stringify(source.args[f.name]) : String(source.args[f.name]));
              const err = argErrors[f.name];
              const descId = `${id}-desc`;
              const describedBy = [f.description ? descId : "", err ? `${id}-err` : ""].filter(Boolean).join(" ") || undefined;
              return (
                <div className="field" key={f.name}>
                  <label htmlFor={id}>{humanizeKey(f.name)}{requiredArgs.has(f.name) ? " *" : ""}</label>
                  {f.description && <p id={descId} className="hint">{f.description}</p>}
                  {f.kind === "enum" ? (
                    <select id={id} aria-describedby={describedBy} value={text} onChange={(e) => setArg(f.name, e.target.value)}>
                      <option value="">—</option>
                      {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : f.kind === "boolean" ? (
                    <input id={id} type="checkbox" aria-describedby={describedBy} checked={source.args[f.name] === true} onChange={(e) => setArg(f.name, e.target.checked)} />
                  ) : (
                    <input id={id} value={text} aria-describedby={describedBy} aria-invalid={err ? true : undefined} onChange={(e) => setArg(f.name, e.target.value)} />
                  )}
                  {err && <p id={`${id}-err`} className="note" role="alert">{err}</p>}
                </div>
              );
            })}
          </div>
          <p className="note">El tablero es compartido: no pongas datos de clientes en los parámetros.</p>
        </fieldset>
      )}
    </div>
  );
}
