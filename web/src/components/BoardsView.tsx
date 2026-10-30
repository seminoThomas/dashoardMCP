import { useEffect, useRef, useState } from "react";
import { ApiError, boardsApi, callToolForWidget } from "../lib/api";
import { LIMITS, type Board, type BoardInput, type BoardSummary, type WidgetConfig, type WidgetInput } from "../lib/boardTypes";
import { moveWidget, nextOrder, sortedWidgets } from "../lib/boardLayout";
import { applyWidgetDraft } from "../lib/boardWidgets";
import { BoardSaver, type PutFn, type SaveResult, type SaverState } from "../lib/boardSaver";
import { createLimiter } from "../lib/concurrency";
import { RunRegistry } from "../lib/runRegistry";
import { runWidget } from "../lib/runWidget";
import { decideSaveOutcome } from "../lib/saveOutcome";
import { emptyWidget } from "../lib/widgetDraft";
import { validateWidget } from "../lib/validateWidget";
import type { Catalog } from "../lib/types";
import { BoardWidgetCard, type WidgetPhase } from "./BoardWidgetCard";
import { WidgetEditor } from "./WidgetEditor";

// WBU-08: tope GLOBAL de 2 widgets en ejecución, compartido por "Actualizar todo", el efecto de carga y "Actualizar" por tarjeta.
const widgetLimiter = createLimiter(2);

const errorMessage = (err: unknown) => {
  if (err instanceof ApiError && err.status === 401) return "Token inválido: volvé a ingresarlo.";
  return err instanceof Error ? err.message : String(err);
};

const putBoard: PutFn = async (id, input, baseVersion) => {
  try {
    return { status: "ok", board: (await boardsApi.update(id, input, baseVersion)).board };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && (e.body as { error?: string }).error === "version_conflict") {
      return { status: "conflict", board: (e.body as { board: Board }).board };
    }
    return { status: "error", message: errorMessage(e), code: e instanceof ApiError && e.status === 404 ? "not_found" : undefined };
  }
};

export function BoardsView({ catalog, active }: { catalog: Catalog; active: boolean }) {
  const [summaries, setSummaries] = useState<BoardSummary[] | null>(null);
  const saver = useRef<BoardSaver | null>(null);
  if (saver.current === null) saver.current = new BoardSaver(putBoard);
  const [saverState, setSaverState] = useState<SaverState>(() => saver.current!.getState());
  useEffect(() => saver.current!.subscribe(setSaverState), []);
  const { board, conflict, saving } = saverState;
  const setBoard = (b: Board | null) => saver.current!.load(b);
  const [err, setErr] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  // `key` identifica el objetivo abierto (id del widget, o un contador para cada "Agregar widget") y re-siembra el formulario.
  const [editing, setEditing] = useState<{ draft: WidgetInput; key: string } | null>(null);
  const newWidgetCount = useRef(0);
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
    setEditing(null); setErr(null);
    try { setBoard((await boardsApi.get(id)).board); }
    catch (e) { setErr(errorMessage(e)); }
  };

  // Cada cambio parte del último tablero confirmado (BoardSaver serializa los PUTs); el conflicto vive en el saver.
  const persist = async (change: (current: BoardInput) => BoardInput): Promise<boolean> => {
    const r = await saver.current!.save(change);
    return handleResult(r);
  };

  // Tras un error (red/500) la pantalla muestra el estado confirmado del servidor más el banner de error existente;
  // el editor de widget sigue abierto con su borrador (solo se cierra si el guardado tuvo éxito). WBU-05 exige
  // conservar el borrador únicamente ante 409, y ese caso lo maneja el banner de conflicto del saver.
  // BAJO-10: ante not_found (otra persona borró el tablero) se suelta el tablero muerto del saver y se cierra el editor.
  const handleResult = async (r: SaveResult): Promise<boolean> => {
    const o = decideSaveOutcome(r);
    if (o.clearBoard) setBoard(null);
    if (o.closeEditor) setEditing(null);
    if (o.reloadList) await loadList();
    if (o.message !== undefined) setErr(o.message);
    return o.ok;
  };

  const runOne = async (w: WidgetConfig) => {
    const n = registry.current.start(w.id);
    await widgetLimiter.run(async () => {
      if (!registry.current.isCurrent(w.id, n)) return;     // una ejecución más nueva lo reemplazó mientras esperaba cupo
      setStates((st) => ({ ...st, [w.id]: { phase: "loading" } }));
      try {
        const run = await runWidget(w, { catalog: catalog.tools, callTool: (tool, args) => callToolForWidget(tool, args, { catalogStale: catalog.stale }) });
        if (registry.current.isCurrent(w.id, n)) setStates((st) => ({ ...st, [w.id]: { phase: "ok", run, at: new Date() } }));
      } catch (e) {
        if (registry.current.isCurrent(w.id, n)) setStates((st) => ({ ...st, [w.id]: { phase: "error", message: e instanceof Error ? e.message : String(e) } }));
      }
    });
  };
  const runAll = () => {
    if (!board) return;
    const runnable = board.widgets.filter((w) => !validateWidget(w, catalog.tools).obsolete);
    for (const w of runnable) void runOne(w);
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
    void persist((cur) => ({ name, widgets: cur.widgets }));
  };

  const saveWidget = (draft: WidgetInput) => {
    if (!board || !editing) return;
    // El editor se cierra solo si el guardado tuvo éxito; ante error o conflicto el borrador no se pierde.
    // El widget se ubica por id (no por índice): si ya no existe, applyWidgetDraft lanza y el banner de error lo muestra.
    void persist((cur) => ({
      name: cur.name,
      widgets: applyWidgetDraft(cur.widgets, draft as WidgetConfig),
    })).then((ok) => { if (ok) setEditing(null); });
  };

  const blocked = conflict !== null || saving;
  const displayWidgets = conflict ? conflict.draft.widgets : board?.widgets ?? [];

  const emptyState = summaries !== null && summaries.length === 0 && !board;
  const newBoardGroup = (
    <div className="board-new" role="group" aria-labelledby="board-new-label">
      <span id="board-new-label" className="field-label">Nuevo tablero</span>
      <div className="board-new-row">
        <input placeholder="Nombre del tablero" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button className="btn" disabled={(summaries?.length ?? 0) >= LIMITS.maxBoards} title={(summaries?.length ?? 0) >= LIMITS.maxBoards ? "Máximo 100 tableros" : undefined} onClick={() => void createBoard()}>Nuevo tablero</button>
      </div>
    </div>
  );

  return (
    <div className="boards">
      {err && <div className="banner bad">{err} <button className="btn" onClick={() => void loadList()}>Reintentar</button></div>}

      {summaries === null ? null : emptyState ? (
        <div className="card empty-state">
          <p className="empty-title">Todavía no hay tableros. Creá el primero.</p>
          {newBoardGroup}
        </div>
      ) : (
        <div className="board-bar">
          <div className="board-current">
            <div className="board-select">
              <label htmlFor="board-select" className="field-label">Tablero</label>
              <select id="board-select" disabled={saving} value={board?.id ?? ""} onChange={(e) => e.target.value && void selectBoard(e.target.value)}>
                <option value="">Elegí un tablero…</option>
                {(summaries ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <button className="btn secondary" disabled={!board || blocked} onClick={renameBoard}>Renombrar</button>
            <button className="btn secondary danger" disabled={!board || blocked} onClick={() => void removeBoard()}>Borrar tablero</button>
          </div>
          {board && (
            <div className="board-actions">
              <button className="btn" disabled={(displayWidgets.length) >= LIMITS.maxWidgetsPerBoard || blocked} title={(displayWidgets.length) >= LIMITS.maxWidgetsPerBoard ? "Máximo 50 widgets por tablero" : undefined}
                onClick={() => { newWidgetCount.current += 1; setEditing({ draft: { ...emptyWidget(), layout: { order: nextOrder(displayWidgets), span: 1 } }, key: `new-${newWidgetCount.current}` }); }}>Agregar widget</button>
              <button className="btn secondary" disabled={blocked} onClick={runAll}>Actualizar todo</button>
            </div>
          )}
          {newBoardGroup}
        </div>
      )}
      {nameError && <p className="banner bad">{nameError}</p>}

      {summaries === null && <p className="muted">Cargando tableros…</p>}

      {conflict && (
        <div className="banner bad">
          Alguien más modificó este tablero. Se cargó la versión nueva; revisá tus cambios y volvé a guardar.
          <button className="btn secondary" disabled={saving} onClick={() => { saver.current!.useServer(); setEditing(null); }}>Usar la versión del servidor</button>
          <button className="btn" disabled={saving} onClick={() => void saver.current!.overwrite().then(handleResult).then((ok) => { if (ok) setEditing(null); })}>Sobrescribir con mi versión</button>
        </div>
      )}

      {board && (
        <>
          {editing && (
            <WidgetEditor key={editing.key} initial={editing.draft} catalog={catalog} blocked={blocked} onSave={saveWidget} onCancel={() => setEditing(null)} />
          )}

          <div className="widgets">
            {sortedWidgets(displayWidgets).map((w, i, arr) => (
              <BoardWidgetCard
                key={w.id ?? i}
                widget={w as WidgetConfig}
                state={states[(w as WidgetConfig).id] ?? { phase: "idle" }}
                obsolete={validateWidget(w, catalog.tools).obsolete}
                blocked={blocked}
                active={active}
                canUp={i > 0}
                canDown={i < arr.length - 1}
                onRefresh={() => void runOne(w as WidgetConfig)}
                onEdit={() => setEditing({ draft: w as WidgetConfig, key: (w as WidgetConfig).id })}
                onRemove={() => { if (w.id) void persist((cur) => ({ name: cur.name, widgets: cur.widgets.filter((x) => x.id !== w.id) })); }}
                onMove={(dir) => { if (w.id) void persist((cur) => ({ name: cur.name, widgets: moveWidget(cur.widgets, w.id!, dir) })); }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
