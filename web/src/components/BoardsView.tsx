import { useEffect, useRef, useState } from "react";
import { ApiError, boardsApi, callToolForWidget } from "../lib/api";
import { LIMITS, type Board, type BoardInput, type BoardSummary, type WidgetConfig, type WidgetInput } from "../lib/boardTypes";
import { moveWidget, nextOrder, sortedWidgets } from "../lib/boardLayout";
import { mapWithLimit } from "../lib/concurrency";
import { RunRegistry } from "../lib/runRegistry";
import { runWidget } from "../lib/runWidget";
import { emptyWidget } from "../lib/widgetDraft";
import { validateWidget } from "../lib/validateWidget";
import type { Catalog } from "../lib/types";
import { BoardWidgetCard, type WidgetPhase } from "./BoardWidgetCard";
import { WidgetEditor } from "./WidgetEditor";

const errorMessage = (err: unknown) => {
  if (err instanceof ApiError && err.status === 401) return "Token inválido: volvé a ingresarlo.";
  return err instanceof Error ? err.message : String(err);
};

export function BoardsView({ catalog, active }: { catalog: Catalog; active: boolean }) {
  const [summaries, setSummaries] = useState<BoardSummary[] | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ draft: WidgetInput; index: number | null } | null>(null);
  const [conflict, setConflict] = useState<{ server: Board; draft: BoardInput } | null>(null);
  const [states, setStates] = useState<Record<string, WidgetPhase>>({});
  const registry = useRef(new RunRegistry());
  const loadedOnce = useRef(false);

  const loadList = async () => {
    try { setSummaries((await boardsApi.list()).boards); setErr(null); }
    catch (e) { setErr(errorMessage(e)); }
  };

  useEffect(() => {
    if (!active || loadedOnce.current) return;
    loadedOnce.current = true;
    void loadList();
  }, [active]);

  const selectBoard = async (id: string) => {
    setConflict(null); setEditing(null); setErr(null);
    try { setBoard((await boardsApi.get(id)).board); }
    catch (e) { setErr(errorMessage(e)); }
  };

  const persist = async (input: BoardInput) => {
    if (!board) return;
    try {
      const r = await boardsApi.update(board.id, input, board.version);
      setBoard(r.board); setConflict(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && (e.body as { error?: string }).error === "version_conflict") {
        setConflict({ server: (e.body as { board: Board }).board, draft: input });
      } else if (e instanceof ApiError && e.status === 404) {
        await loadList(); setErr(errorMessage(e));
      } else setErr(errorMessage(e));
    }
  };

  const runOne = async (w: WidgetConfig) => {
    const n = registry.current.start(w.id);
    setStates((st) => ({ ...st, [w.id]: { phase: "loading" } }));
    try {
      const run = await runWidget(w, { catalog: catalog.tools, callTool: callToolForWidget });
      if (registry.current.isCurrent(w.id, n)) setStates((st) => ({ ...st, [w.id]: { phase: "ok", run, at: new Date() } }));
    } catch (e) {
      if (registry.current.isCurrent(w.id, n)) setStates((st) => ({ ...st, [w.id]: { phase: "error", message: e instanceof Error ? e.message : String(e) } }));
    }
  };
  const runAll = () => {
    if (!board) return;
    const runnable = board.widgets.filter((w) => !validateWidget(w, catalog.tools).obsolete);
    void mapWithLimit(runnable, 2, runOne);
  };

  useEffect(() => {
    if (active && board) runAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, board?.id, board?.version]);

  const createBoard = async () => {
    const name = newName.trim();
    if (name === "") { setNameError("Poné un nombre (hasta 80 caracteres)."); return; }
    setNameError(null);
    try {
      const r = await boardsApi.create({ name, widgets: [] } as unknown as BoardInput);
      setNewName(""); setBoard(r.board); await loadList();
    } catch (e) { setErr(errorMessage(e)); }
  };

  const removeBoard = async () => {
    if (!board) return;
    if (!window.confirm(`¿Borrar el tablero «${board.name}»? Esta acción no se puede deshacer.`)) return;
    try { await boardsApi.remove(board.id); setBoard(null); await loadList(); }
    catch (e) { setErr(errorMessage(e)); }
  };

  const renameBoard = () => {
    if (!board) return;
    const name = window.prompt("Nuevo nombre del tablero", board.name)?.trim();
    if (!name) return;
    void persist({ name, widgets: board.widgets });
  };

  const saveWidget = (draft: WidgetInput) => {
    if (!board || !editing) return;
    const widgets = editing.index === null ? [...board.widgets, draft as WidgetConfig] : board.widgets.map((w, i) => (i === editing.index ? (draft as WidgetConfig) : w));
    setEditing(null);
    void persist({ name: board.name, widgets });
  };

  const blocked = conflict !== null;
  const displayWidgets = conflict ? conflict.draft.widgets : board?.widgets ?? [];

  return (
    <div>
      {err && <div className="banner bad">{err} <button className="btn" onClick={() => void loadList()}>Reintentar</button></div>}

      <div className="board-bar">
        <select value={board?.id ?? ""} onChange={(e) => e.target.value && void selectBoard(e.target.value)}>
          <option value="">Elegí un tablero…</option>
          {(summaries ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input placeholder="Nombre del tablero" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button className="btn" disabled={(summaries?.length ?? 0) >= LIMITS.maxBoards} title={(summaries?.length ?? 0) >= LIMITS.maxBoards ? "Máximo 100 tableros" : undefined} onClick={() => void createBoard()}>Nuevo tablero</button>
        <button className="btn" disabled={!board || blocked} onClick={renameBoard}>Renombrar</button>
        <button className="btn" disabled={!board || blocked} onClick={() => void removeBoard()}>Borrar tablero</button>
      </div>
      {nameError && <p className="banner bad">{nameError}</p>}

      {summaries === null && <p className="muted">Cargando tableros…</p>}
      {summaries !== null && summaries.length === 0 && !board && <p className="muted">Todavía no hay tableros. Creá el primero.</p>}

      {conflict && (
        <div className="banner bad">
          Alguien más modificó este tablero. Se cargó la versión nueva; revisá tus cambios y volvé a guardar.
          <button className="btn" onClick={() => { setBoard(conflict.server); setConflict(null); }}>Usar la versión del servidor</button>
          <button className="btn" onClick={() => { const c = conflict; setConflict(null); void persistWith(c.draft, c.server.version); }}>Sobrescribir con mi versión</button>
        </div>
      )}

      {board && (
        <>
          <div className="board-bar">
            <button className="btn" disabled={(displayWidgets.length) >= LIMITS.maxWidgetsPerBoard || blocked} title={(displayWidgets.length) >= LIMITS.maxWidgetsPerBoard ? "Máximo 50 widgets por tablero" : undefined}
              onClick={() => setEditing({ draft: { ...emptyWidget(), layout: { order: nextOrder(displayWidgets), span: 1 } }, index: null })}>Agregar widget</button>
            <button className="btn" disabled={blocked} onClick={runAll}>Actualizar todo</button>
          </div>

          {editing && (
            <WidgetEditor initial={editing.draft} catalog={catalog} blocked={blocked} onSave={saveWidget} onCancel={() => setEditing(null)} />
          )}

          <div className="widgets">
            {sortedWidgets(displayWidgets).map((w, i, arr) => (
              <BoardWidgetCard
                key={w.id ?? i}
                widget={w as WidgetConfig}
                state={states[(w as WidgetConfig).id] ?? { phase: "idle" }}
                obsolete={validateWidget(w, catalog.tools).obsolete}
                blocked={blocked}
                canUp={i > 0}
                canDown={i < arr.length - 1}
                onRefresh={() => void runOne(w as WidgetConfig)}
                onEdit={() => setEditing({ draft: w as WidgetConfig, index: displayWidgets.indexOf(w) })}
                onRemove={() => { if (w.id) void persist({ name: board.name, widgets: board.widgets.filter((x) => x.id !== w.id) }); }}
                onMove={(dir) => { if (w.id) void persist({ name: board.name, widgets: moveWidget(board.widgets, w.id, dir) }); }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );

  async function persistWith(input: BoardInput, baseVersion: number) {
    if (!board) return;
    try { const r = await boardsApi.update(board.id, input, baseVersion); setBoard(r.board); setConflict(null); }
    catch (e) { setErr(errorMessage(e)); }
  }
}
