import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BoardsView } from "../components/BoardsView";
import { WidgetBody } from "../components/WidgetBody";
import { api } from "../lib/api";
import { readSub, subPanelHidden, writeSub, type Sub } from "../lib/dataSub";
import { humanizeKey } from "../lib/format";
import type { Catalog, ToolResult } from "../lib/types";
import { toView } from "../lib/widgetViews";
import { WIDGETS, buildWidgetArgs, lastDays, type Widget } from "../lib/widgets";

type CallResponse = { status: "ok"; result: ToolResult } | { status: string };
type State = { phase: "idle" | "loading" | "ok" | "error"; result?: ToolResult; message?: string; at?: Date };

function WidgetCard({ widget, catalog, days }: { widget: Widget; catalog: Catalog; days: number }) {
  const info = catalog.tools.find((t) => t.name === widget.tool);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [state, setState] = useState<State>({ phase: "idle" });
  const requestId = useRef(0);
  const missingInput = (widget.inputs ?? []).some((k) => !(extra[k] ?? "").trim());

  const load = useCallback(async () => {
    if (!info || !info.readOnly || missingInput) return;
    const mine = ++requestId.current;
    setState({ phase: "loading" });
    try {
      const args = buildWidgetArgs(info.inputSchema, lastDays(days), extra);
      const res = await api<CallResponse>(`/api/tools/${widget.tool}/call`, { method: "POST", body: { args } });
      if (res.status !== "ok") throw new Error("La tool no devolvió un resultado de lectura");
      const result = (res as { result: ToolResult }).result;
      if (mine !== requestId.current) return;
      setState(result.ok ? { phase: "ok", result, at: new Date() } : { phase: "error", result, message: result.error ?? "n8n respondió con error" });
    } catch (err) {
      if (mine !== requestId.current) return;
      setState({ phase: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }, [info, days, extra, missingInput, widget.tool]);

  useEffect(() => {
    void load();
    // `extra` se aplica con el botón, no en cada tecla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, days, widget.tool]);

  return (
    <section className="card widget">
      <h3>
        <span>{widget.title}</span>
        <button className="btn secondary" onClick={() => void load()} disabled={state.phase === "loading" || !info || missingInput}>
          {state.phase === "loading" ? "…" : "Actualizar"}
        </button>
      </h3>
      {!info && <p className="muted">La tool {widget.tool} no está en el catálogo del MCP.</p>}
      {info && !info.readOnly && <p className="muted">Bloqueada: la tool no está marcada como solo lectura.</p>}
      {(widget.inputs ?? []).map((key) => (
        <div className="field" key={key}>
          <label htmlFor={`w-${widget.id}-${key}`}>{humanizeKey(key)} *</label>
          <input
            id={`w-${widget.id}-${key}`}
            value={extra[key] ?? ""}
            onChange={(e) => setExtra((x) => ({ ...x, [key]: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && state.phase !== "loading" && void load()}
          />
        </div>
      ))}
      {missingInput && <p className="muted">Completá el dato y pulsá Actualizar.</p>}
      {state.phase === "loading" && <p className="muted">Cargando…</p>}
      {state.phase === "error" && (
        <div className="widget-error">
          <p>No se pudieron cargar estos datos. Probá de nuevo con Actualizar.</p>
          <details>
            <summary className="muted">Detalle técnico</summary>
            <p className="muted">
              {state.message}
              {state.result?.trace_id && <> · trace {state.result.trace_id}</>}
            </p>
          </details>
        </div>
      )}
      {state.phase === "ok" && state.result && (
        <>
          <WidgetBody view={toView(widget.id, state.result.data)} />
          {state.at && (
            <div className="updated">Actualizado a las {state.at.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</div>
          )}
        </>
      )}
    </section>
  );
}

export function DataView({ catalog, active = true }: { catalog: Catalog; active?: boolean }) {
  const [days, setDays] = useState(7);
  const [sub, setSub] = useState<Sub>(() => readSub(storage()));
  const widgets = useMemo(() => WIDGETS, []);
  const changeSub = (next: Sub) => { setSub(next); writeSub(storage(), next); };
  return (
    <>
      <div className="subnav" role="tablist">
        <button role="tab" aria-selected={sub === "widgets"} onClick={() => changeSub("widgets")}>Widgets fijos</button>
        <button role="tab" aria-selected={sub === "boards"} onClick={() => changeSub("boards")}>Mis tableros</button>
      </div>
      <div hidden={subPanelHidden(sub, "widgets")}>
        {sub === "widgets" && (
        <>
          <div className="filters">
            <label className="muted" htmlFor="range" style={{ alignSelf: "center" }}>
              Rango
            </label>
            <select id="range" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={1}>Últimas 24 h</option>
              <option value={7}>Últimos 7 días</option>
              <option value={30}>Últimos 30 días</option>
            </select>
          </div>
          <div className="widgets">
            {widgets.map((w) => (
              <WidgetCard key={w.id} widget={w} catalog={catalog} days={days} />
            ))}
          </div>
        </>
        )}
      </div>
      {/* BoardsView queda montado (oculto) al ir a "Widgets fijos": así no se pierde el borrador abierto (BAJO-04). */}
      <div hidden={subPanelHidden(sub, "boards")}>
        <BoardsView catalog={catalog} active={active && sub === "boards"} />
      </div>
    </>
  );
}

function storage(): Storage | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}
