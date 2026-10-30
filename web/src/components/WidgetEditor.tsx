import { useState } from "react";
import { RANGE_PRESETS, dateInputBounds, formatRangeLabel, rangeFromSelect, rangeSelectValue, validateRange } from "../lib/dateRange";
import { CHART_OPTIONS, EMPTY_SOURCES, FIELD_HELP, GRAIN_OPTIONS, INTRO_STEPS, INTRO_TITLE, KEY_KIND_OPTIONS, NO_ISSUES, RANGE_FIXED_NOTE, SPAN_OPTIONS, helpId } from "../lib/fieldHelp";
import { dimensionLabel, formatIssue } from "../lib/issueLabels";
import { extractRowSets } from "../lib/rowSets";
import { validateWidget } from "../lib/validateWidget";
import { isSaveable, nextAlias, removeSource } from "../lib/widgetDraft";
import type { GrainName, WidgetInput, SourceSpec } from "../lib/boardTypes";
import type { Catalog } from "../lib/types";
import { Hint } from "./FieldHint";
import { SourceEditor } from "./SourceEditor";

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
  const [showIntro, setShowIntro] = useState(initial.sources.length === 0);   // la guía se despliega sola en widgets nuevos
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

  const setAbsolute = (patch: { from?: string; to?: string }) =>
    setDraft((d) => (d.range.kind === "absolute" ? { ...d, range: { ...d.range, ...patch } } : d));
  const rangeError = validateRange(draft.range);
  const bounds = draft.range.kind === "absolute" ? dateInputBounds(draft.range) : undefined;

  const validation = validateWidget(draft, catalog.tools);
  const errors = validation.issues.filter((i) => i.severity === "error");
  const warnings = validation.issues.filter((i) => i.severity === "warning");
  const canAddSource = nextAlias(draft.sources) !== null;
  const hasPendingArgErrors = draft.sources.some((s) => argInvalid[s.alias]);
  const canSave = validation.ok && isSaveable(draft) && !blocked && !hasPendingArgErrors && !rangeError;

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

      <details className="editor-intro" open={showIntro} onToggle={(e) => setShowIntro(e.currentTarget.open)}>
        <summary>{INTRO_TITLE}</summary>
        <ol className="intro-steps">{INTRO_STEPS.map((s) => <li key={s}>{s.replace(/^\d+\.\s*/, "")}</li>)}</ol>
      </details>

      <section className="editor-section" role="group" aria-labelledby="ed-general">
        <h4 id="ed-general" className="section-title">{FIELD_HELP["section.general"].label}</h4>
        <div className="fields">
          <div className="field"><label htmlFor="w-title">{FIELD_HELP["widget.title"].label}</label>
            <input id="w-title" maxLength={120} aria-describedby={helpId("widget.title")} value={draft.title} onChange={(e) => set("title", e.target.value)} />
            <Hint field="widget.title" />
          </div>
          <div className="field"><label htmlFor="w-chart">{FIELD_HELP["widget.chart"].label}</label>
            <select id="w-chart" aria-describedby={`${helpId("widget.chart")} ${helpId("widget.chart", "current")}`} value={draft.chart} onChange={(e) => set("chart", e.target.value as WidgetInput["chart"])}>
              {CHART_OPTIONS.map((o) => <option key={o.value} value={o.value} title={o.hint}>{o.label}</option>)}
            </select>
            <Hint field="widget.chart" />
            <p id={helpId("widget.chart", "current")} className="hint hint-current">{CHART_OPTIONS.find((o) => o.value === draft.chart)?.hint}</p>
          </div>
          <div className="field"><label htmlFor="w-range">{FIELD_HELP["widget.range"].label}</label>
            <select id="w-range" aria-describedby={helpId("widget.range")} value={rangeSelectValue(draft.range)} onChange={(e) => set("range", rangeFromSelect(e.target.value, new Date(), draft.range))}>
              {draft.range.kind === "relative" && rangeSelectValue(draft.range) === "custom-relative" && <option value="custom-relative">{formatRangeLabel(draft.range)}</option>}
              {RANGE_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
            <Hint field="widget.range" />
          </div>
          <div className="field"><label htmlFor="w-span">{FIELD_HELP["widget.span"].label}</label>
            <select id="w-span" aria-describedby={helpId("widget.span")} value={draft.layout.span} onChange={(e) => set("layout", { ...draft.layout, span: Number(e.target.value) as 1 | 2 })}>
              {SPAN_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <Hint field="widget.span" />
          </div>
        </div>
        {draft.range.kind === "absolute" && (
          <div className="range-custom">
            <div className="fields">
              <div className="field"><label htmlFor="w-from">{FIELD_HELP["widget.rangeFrom"].label}</label>
                <input id="w-from" type="date" aria-describedby={helpId("widget.rangeFrom")} aria-invalid={rangeError ? true : undefined}
                  min={bounds?.from.min} max={bounds?.from.max} value={draft.range.from} onChange={(e) => setAbsolute({ from: e.target.value })} />
                <Hint field="widget.rangeFrom" />
              </div>
              <div className="field"><label htmlFor="w-to">{FIELD_HELP["widget.rangeTo"].label}</label>
                <input id="w-to" type="date" aria-describedby={helpId("widget.rangeTo")} aria-invalid={rangeError ? true : undefined}
                  min={bounds?.to.min} max={bounds?.to.max} value={draft.range.to} onChange={(e) => setAbsolute({ to: e.target.value })} />
                <Hint field="widget.rangeTo" />
              </div>
            </div>
            <p className="hint">{RANGE_FIXED_NOTE}</p>
            {rangeError ? <p className="issue error" role="alert">{rangeError}</p> : <p className="hint hint-current">Rango elegido: {formatRangeLabel(draft.range)}</p>}
          </div>
        )}
      </section>

      <section className="editor-section" role="group" aria-labelledby="ed-key">
        <h4 id="ed-key" className="section-title">{FIELD_HELP["section.key"].label}</h4>
        <p className="hint">{FIELD_HELP["section.key"].hint}</p>
        <div className="fields">
          <div className="field"><label htmlFor="w-keykind">{FIELD_HELP["key.kind"].label}</label>
            <select id="w-keykind" aria-describedby={helpId("key.kind")} value={draft.key.kind} onChange={(e) => set("key", e.target.value === "time" ? { kind: "time", grain: "day" } : { kind: "dimension", by: dimensionOptions[0] ?? "metrica" })}>
              {KEY_KIND_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <Hint field="key.kind" />
          </div>
          {draft.key.kind === "time" ? (
            <div className="field"><label htmlFor="w-grain">{FIELD_HELP["key.grain"].label}</label>
              <select id="w-grain" aria-describedby={helpId("key.grain")} value={draft.key.grain} onChange={(e) => set("key", { kind: "time", grain: e.target.value as GrainName })}>
                {GRAIN_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <Hint field="key.grain" />
            </div>
          ) : (
            <div className="field"><label htmlFor="w-by">{FIELD_HELP["key.by"].label}</label>
              <select id="w-by" aria-describedby={helpId("key.by")} value={draft.key.by} onChange={(e) => set("key", { kind: "dimension", by: e.target.value })}>
                {dimensionOptions.length === 0 && <option value="metrica">{dimensionLabel("metrica")}</option>}
                {dimensionOptions.map((n) => <option key={n} value={n}>{dimensionLabel(n)}</option>)}
              </select>
              <Hint field="key.by" />
            </div>
          )}
        </div>
      </section>

      <section className="editor-section" role="group" aria-labelledby="ed-sources">
        <h4 id="ed-sources" className="section-title">{FIELD_HELP["section.sources"].label}</h4>
        <p className="hint">{FIELD_HELP["section.sources"].hint}</p>
        {draft.sources.length === 0 && <p className="muted empty-sources">{EMPTY_SOURCES}</p>}
        {draft.sources.map((s, i) => (
          <SourceEditor key={s.alias} widget={draft} source={s} catalog={catalog} onChange={(next) => setSource(i, next)} onRemove={() => setDraft(removeSource(draft, s.alias))} onArgErrors={setSourceArgInvalid} />
        ))}
        <button type="button" className="btn" disabled={!canAddSource} title={canAddSource ? undefined : "Máximo 6 fuentes por widget"} onClick={addSource}>+ Agregar fuente</button>
      </section>

      <section className="editor-section" role="group" aria-labelledby="ed-validation">
        <h4 id="ed-validation" className="section-title">Validación</h4>
        {errors.length === 0 && warnings.length === 0 && <p className="muted">{NO_ISSUES}</p>}
        {errors.map((i, k) => <p key={`e${k}`} className="issue error">{formatIssue(i, draft)}</p>)}
        {warnings.map((i, k) => <p key={`w${k}`} className="issue warning">{formatIssue(i, draft)}</p>)}
      </section>

      <div className="editor-actions">
        <button className="btn" disabled={!canSave} onClick={() => onSave(draft)}>Guardar widget</button>
        <button className="btn ghost" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}
