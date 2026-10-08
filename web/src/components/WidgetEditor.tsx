import { useState } from "react";
import { extractRowSets } from "../lib/rowSets";
import { validateWidget } from "../lib/validateWidget";
import { defaultKeyFor, isSaveable, nextAlias, removeSource } from "../lib/widgetDraft";
import type { WidgetInput, SourceSpec } from "../lib/boardTypes";
import type { Catalog } from "../lib/types";
import { SourceEditor, defaultSource } from "./SourceEditor";

const safeRowSets = (schema: Record<string, unknown> | undefined) => { try { return extractRowSets(schema); } catch { return []; } };

export function WidgetEditor({
  initial, catalog, onSave, onCancel, blocked = false,
}: {
  initial: WidgetInput;
  catalog: Catalog;
  onSave: (w: WidgetInput) => void;
  onCancel: () => void;
  blocked?: boolean;
}) {
  const [draft, setDraft] = useState<WidgetInput>(initial);
  // Fuentes (por alias) con un argumento inválido sin corregir: el valor previo es el que se guardaría, así que se bloquea guardar.
  const [argInvalid, setArgInvalid] = useState<Record<string, boolean>>({});
  const setSourceArgInvalid = (alias: string, has: boolean) => setArgInvalid((m) => (!!m[alias] === has ? m : { ...m, [alias]: has }));
  const set = <K extends keyof WidgetInput>(key: K, value: WidgetInput[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setSource = (i: number, s: SourceSpec) => setDraft((d) => ({ ...d, sources: d.sources.map((x, j) => (j === i ? s : x)) }));

  const dimensionOptions = (() => {
    const names = new Set<string>();
    for (const s of draft.sources) {
      const info = catalog.tools.find((t) => t.name === s.tool);
      const rs = safeRowSets(info?.outputSchema).find((r) => r.path === s.rowSet);
      if (!rs) continue;
      if (rs.keyColumn?.role === "dimension" && !rs.keyColumn.pii) names.add(rs.keyColumn.name);
      for (const c of rs.columns) if (c.role === "dimension" && !c.pii) names.add(c.name);
    }
    if (draft.sources.some((s) => s.unpivot)) names.add("metrica");
    return [...names];
  })();

  const validation = validateWidget(draft, catalog.tools);
  const errors = validation.issues.filter((i) => i.severity === "error");
  const warnings = validation.issues.filter((i) => i.severity === "warning");
  const canAddSource = nextAlias(draft.sources) !== null;
  const hasPendingArgErrors = draft.sources.some((s) => argInvalid[s.alias]);
  const canSave = validation.ok && isSaveable(draft) && !blocked && !hasPendingArgErrors;

  const addSource = () => {
    const alias = nextAlias(draft.sources);
    if (!alias) return;
    const ns: SourceSpec = { alias, tool: "", args: {}, rowSet: "data", measures: [] };
    setDraft((d) => ({ ...d, sources: [...d.sources, ns] }));
  };

  return (
    <div className="editor card">
      <div className="editor-head">
        <strong className="editor-title">{initial.title === "Nuevo widget" ? "Nuevo widget" : `Editar «${initial.title}»`}</strong>
      </div>

      <section className="editor-section" role="group" aria-labelledby="ed-general">
        <h4 id="ed-general" className="section-title">General</h4>
        <div className="fields">
          <div className="field"><label htmlFor="w-title">Título</label><input id="w-title" maxLength={120} value={draft.title} onChange={(e) => set("title", e.target.value)} /></div>
          <div className="field"><label htmlFor="w-chart">Tipo de gráfico</label>
            <select id="w-chart" value={draft.chart} onChange={(e) => set("chart", e.target.value as WidgetInput["chart"])}>
              {["bar", "line", "pie", "table"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="w-range">Rango</label>
            <select id="w-range" value={draft.range.days} onChange={(e) => set("range", { kind: "relative", days: Number(e.target.value) })}>
              <option value={1}>Últimas 24 h</option>
              <option value={7}>Últimos 7 días</option>
              <option value={30}>Últimos 30 días</option>
            </select>
          </div>
          <div className="field"><label htmlFor="w-span">Ancho</label>
            <select id="w-span" value={draft.layout.span} onChange={(e) => set("layout", { ...draft.layout, span: Number(e.target.value) as 1 | 2 })}>
              <option value={1}>Normal</option>
              <option value={2}>Doble</option>
            </select>
          </div>
        </div>
      </section>

      <section className="editor-section" role="group" aria-labelledby="ed-key">
        <h4 id="ed-key" className="section-title">Llave del cruce</h4>
        <div className="fields">
          <div className="field"><label htmlFor="w-keykind">Cruce por</label>
            <select id="w-keykind" value={draft.key.kind} onChange={(e) => set("key", e.target.value === "time" ? { kind: "time", grain: "day" } : { kind: "dimension", by: dimensionOptions[0] ?? "metrica" })}>
              <option value="time">Tiempo</option>
              <option value="dimension">Dimensión</option>
            </select>
          </div>
          {draft.key.kind === "time" ? (
            <div className="field"><label htmlFor="w-grain">Grano</label>
              <select id="w-grain" value={draft.key.grain} onChange={(e) => set("key", { kind: "time", grain: e.target.value as "hour" | "day" | "week" })}>
                <option value="hour">Hora</option><option value="day">Día</option><option value="week">Semana</option>
              </select>
            </div>
          ) : (
            <div className="field"><label htmlFor="w-by">Dimensión</label>
              <select id="w-by" value={draft.key.by} onChange={(e) => set("key", { kind: "dimension", by: e.target.value })}>
                {dimensionOptions.length === 0 && <option value="metrica">metrica</option>}
                {dimensionOptions.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          )}
        </div>
      </section>

      <section className="editor-section" role="group" aria-labelledby="ed-sources">
        <h4 id="ed-sources" className="section-title">Fuentes</h4>
        {draft.sources.length === 0 && <p className="muted">Todavía no hay fuentes. Agregá la primera y elegí su tool.</p>}
        {draft.sources.map((s, i) => (
          <SourceEditor key={s.alias} widget={draft} source={s} catalog={catalog} onChange={(next) => setSource(i, next)} onRemove={() => setDraft(removeSource(draft, s.alias))} onArgErrors={setSourceArgInvalid} />
        ))}
        <button type="button" className="btn" disabled={!canAddSource} title={canAddSource ? undefined : "Máximo 6 fuentes por widget"} onClick={addSource}>+ Agregar fuente</button>
      </section>

      <section className="editor-section" role="group" aria-labelledby="ed-validation">
        <h4 id="ed-validation" className="section-title">Validación</h4>
        {errors.length === 0 && warnings.length === 0 && <p className="muted">Sin problemas.</p>}
        {errors.map((i, k) => <p key={`e${k}`} className="issue error">{i.path}: {i.message}</p>)}
        {warnings.map((i, k) => <p key={`w${k}`} className="issue warning">{i.path}: {i.message}</p>)}
      </section>

      <div className="editor-actions">
        <button className="btn" disabled={!canSave} onClick={() => onSave(draft)}>Guardar widget</button>
        <button className="btn ghost" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}
