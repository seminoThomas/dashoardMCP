import { Suspense, lazy } from "react";
import { cardClass } from "../lib/boardLayout";
import { formatRangeLabel } from "../lib/dateRange";
import { sourceChip } from "../lib/sourcePicker";
import type { WidgetRun } from "../lib/runWidget";
import type { WidgetConfig } from "../lib/boardTypes";
import { shouldMountChart } from "../lib/chartMount";
import { extraRunWarnings } from "../lib/warnings";
import { WarningsList } from "./WarningsList";

const ChartView = lazy(() => import("./ChartView"));

export type WidgetPhase = { phase: "idle" | "loading" | "ok" | "error"; run?: WidgetRun; at?: Date; message?: string };

const hhmm = (d: Date) => d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });

export function BoardWidgetCard({
  widget, state, obsolete, onRefresh, onEdit, onRemove, onMove, canUp, canDown, blocked, active,
}: {
  widget: WidgetConfig;
  state: WidgetPhase;
  obsolete: boolean;
  onRefresh: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onMove: (dir: "up" | "down") => void;
  canUp: boolean;
  canDown: boolean;
  blocked: boolean;
  active: boolean;
}) {
  return (
    <div className={cardClass(widget)}>
      <div className="widget-head">
        <strong className="widget-title">{widget.title}</strong>
        <div className="widget-actions">
        <button className="btn secondary" disabled={blocked} onClick={onRefresh}>Actualizar</button>
        <button className="btn secondary" disabled={blocked} onClick={onEdit}>Editar</button>
        <button className="btn secondary" disabled={blocked || !canUp} onClick={() => onMove("up")}>↑</button>
        <button className="btn secondary" disabled={blocked || !canDown} onClick={() => onMove("down")}>↓</button>
        <button className="btn secondary danger" disabled={blocked} onClick={() => { if (window.confirm(`¿Quitar el widget «${widget.title}»?`)) onRemove(); }}>Quitar</button>
        </div>
      </div>

      {obsolete ? (
        <p className="muted">Este widget quedó obsoleto: la tool o su contrato cambiaron. Editalo o borralo.</p>
      ) : state.phase === "loading" ? (
        <p className="muted">Cargando…</p>
      ) : state.phase === "error" ? (
        <p className="widget-error bad">{state.message}</p>
      ) : shouldMountChart({ active, phase: state.phase, hasRun: !!state.run }) && state.run ? (
        <Suspense fallback={<p className="muted">Cargando gráfico…</p>}>
          <ChartView model={state.run.model} />
        </Suspense>
      ) : null}

      {state.run && <WarningsList warnings={extraRunWarnings(state.run)} />}
      {state.run && (
        <p>
          {state.run.sources.map((s) => {
            const chip = sourceChip(s.state);
            return chip ? <span key={s.alias} className="badge">{s.alias}: {chip}</span> : null;
          })}
          {state.run.sources.map((s) => (s.partial ? <span key={`p${s.alias}`} className="badge">muestra parcial</span> : null))}
        </p>
      )}
      {widget.range.kind === "absolute" && <p className="muted">Rango fijo: {formatRangeLabel(widget.range)}</p>}
      {state.at && <p className="muted">Actualizado {hhmm(state.at)}</p>}
    </div>
  );
}
