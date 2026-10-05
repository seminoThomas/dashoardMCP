import { useState } from "react";
import { extractRowSets } from "../lib/rowSets";
import { validateWidget } from "../lib/validateWidget";
import { defaultKeyFor, isSaveable, nextAlias, removeSource } from "../lib/widgetDraft";
import type { WidgetInput } from "../lib/boardTypes";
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
  const set = <K extends keyof WidgetInput>(key: K, value: WidgetInput[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setSource = (i: number, s: WidgetInput["sources"][number]) => setDraft((d) => ({ ...d, sources: d.sources.map((x, j) => (j === i ? s : x)) }));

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

  const addSource = () => {
    const alias = nextAlias(draft.sources);
    const tool = catalog.tools.find((t) => safeRowSets(t.outputSchema).length > 0);
    if (!alias || !tool) return;
    const rs = safeRowSets(tool.outputSchema)[0];
    const ns = defaultSource(alias, tool.name, rs);
    const sources = [...draft.sources, ns];
    const key = draft.sources.length === 0 ? defaultKeyFor(rs) : null;
    setDraft((d) => ({ ...d, sources, ...(key ? { key } : {}) }));
  };

  return (
    <div className="editor card">
      <fieldset>
        <legend>General</legend>
        <div className="field"><label>Título</label><input maxLength={120} value={draft.title} onChange={(e) => set("title", e.target.value)} /></div>
        <div className="field"><label>Tipo</label>
          <select value={draft.chart} onChange={(e) => set("chart", e.target.value as WidgetInput["chart"])}>
            {["bar", "line", "pie", "table"].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="field"><label>Rango (días)</label>
          <select value={draft.range.days} onChange={(e) => set("range", { kind: "relative", days: Number(e.target.value) })}>
            {[1, 7, 30].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="field"><label>Ancho</label>
          <select value={draft.layout.span} onChange={(e) => set("layout", { ...draft.layout, span: Number(e.target.value) as 1 | 2 })}>
            <option value={1}>1</option>
            <option value={2}>2</option>
          </select>
        </div>
      </fieldset>

      <fieldset>
        <legend>Llave del cruce</legend>
        <div className="field"><label>Tipo de llave</label>
          <select value={draft.key.kind} onChange={(e) => set("key", e.target.value === "time" ? { kind: "time", grain: "day" } : { kind: "dimension", by: "metrica" })}>
            <option value="time">Tiempo</option>
            <option value="dimension">Dimensión</option>
          </select>
        </div>
        {draft.key.kind === "time" ? (
          <div className="field"><label>Grano</label>
            <select value={draft.key.grain} onChange={(e) => set("key", { kind: "time", grain: e.target.value as "hour" | "day" | "week" })}>
              {["hour", "day", "week"].map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
        ) : (
          <div className="field"><label>Dimensión</label>
            <select value={draft.key.by} onChange={(e) => set("key", { kind: "dimension", by: e.target.value })}>
              {dimensionOptions.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>Fuentes</legend>
        {draft.sources.map((s, i) => (
          <SourceEditor key={s.alias} widget={draft} source={s} catalog={catalog} onChange={(next) => setSource(i, next)} onRemove={() => setDraft(removeSource(draft, s.alias))} />
        ))}
        <button type="button" className="btn" disabled={!canAddSource} title={canAddSource ? undefined : "Máximo 6 fuentes por widget"} onClick={addSource}>Agregar fuente</button>
      </fieldset>

      <fieldset>
        <legend>Validación</legend>
        {errors.map((i, k) => <p key={`e${k}`} className="banner bad">{i.path}: {i.message}</p>)}
        {warnings.map((i, k) => <p key={`w${k}`} className="note">{i.path}: {i.message}</p>)}
        {errors.length === 0 && warnings.length === 0 && <p className="muted">Sin problemas.</p>}
      </fieldset>

      <div className="board-bar">
        <button className="btn" disabled={!validation.ok || !isSaveable(draft) || blocked} onClick={() => onSave(draft)}>Guardar widget</button>
        <button className="btn" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}
