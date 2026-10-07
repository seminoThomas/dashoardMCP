import type { Board, BoardInput } from "./boardTypes";

export type PutResult =
  | { status: "ok"; board: Board }
  | { status: "conflict"; board: Board }
  | { status: "error"; message: string; code?: "not_found" };

export type PutFn = (boardId: string, input: BoardInput, baseVersion: number) => Promise<PutResult>;

export type Conflict = { server: Board; draft: BoardInput };

export type SaveResult =
  | { status: "ok"; board: Board }
  | { status: "conflict"; conflict: Conflict }
  | { status: "error"; message: string; code?: "not_found"; draft: BoardInput }
  | { status: "stale" };

export type SaverState = { board: Board | null; saving: boolean; conflict: Conflict | null };

/**
 * Serializa los guardados de un tablero (WBU-05). Cada cambio es una función sobre el borrador MÁS RECIENTE
 * (el último tablero confirmado), nunca sobre un render viejo, y se envía con la última versión confirmada.
 * Un 409 deja el borrador en `conflict` hasta que el usuario elija `useServer()` u `overwrite()` tenga éxito.
 * Un error de red/500 devuelve el borrador en el resultado y deja la última versión confirmada.
 */
export class BoardSaver {
  private board: Board | null = null;
  private conflict: Conflict | null = null;
  private pending = 0;
  private gen = 0;
  private tail: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(s: SaverState) => void>();
  private snapshot: SaverState = { board: null, saving: false, conflict: null };

  constructor(private readonly put: PutFn) {}

  getState(): SaverState { return this.snapshot; }

  subscribe(fn: (s: SaverState) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Carga (o limpia) el tablero base. Los PUTs en vuelo del tablero anterior se ignoran. */
  load(board: Board | null): void {
    this.gen += 1;
    this.board = board;
    this.conflict = null;
    this.notify();
  }

  /** "Usar la versión del servidor": descarta el borrador. */
  useServer(): void {
    if (!this.conflict) return;
    this.board = this.conflict.server;
    this.conflict = null;
    this.notify();
  }

  save(change: (current: BoardInput) => BoardInput): Promise<SaveResult> {
    const gen = this.gen;
    return this.enqueue(async () => {
      if (gen !== this.gen) return { status: "stale" };
      if (this.conflict) {
        // Un guardado anterior ya chocó: el cambio se suma al borrador, sin enviarse.
        this.conflict = { server: this.conflict.server, draft: change(this.conflict.draft) };
        this.notify();
        return { status: "conflict", conflict: this.conflict };
      }
      if (!this.board) return { status: "error", message: "No hay un tablero cargado.", draft: change({ name: "", widgets: [] }) };
      const draft = change({ name: this.board.name, widgets: this.board.widgets });
      return this.send(draft, this.board.version, gen);
    });
  }

  /** "Sobrescribir con mi versión": reenvía el borrador con la versión del servidor del último 409. */
  overwrite(): Promise<SaveResult> {
    const gen = this.gen;
    return this.enqueue(async () => {
      if (gen !== this.gen) return { status: "stale" };
      const c = this.conflict;
      if (!c) return { status: "error", message: "No hay un conflicto para sobrescribir.", draft: { name: this.board?.name ?? "", widgets: this.board?.widgets ?? [] } };
      return this.send(c.draft, c.server.version, gen);
    });
  }

  private async send(draft: BoardInput, baseVersion: number, gen: number): Promise<SaveResult> {
    const boardId = this.board?.id ?? this.conflict?.server.id ?? "";
    let res: PutResult;
    try { res = await this.put(boardId, draft, baseVersion); }
    catch (e) { res = { status: "error", message: e instanceof Error ? e.message : String(e) }; }
    if (gen !== this.gen) return { status: "stale" };
    if (res.status === "ok") {
      this.board = res.board; this.conflict = null;
      return { status: "ok", board: res.board };
    }
    if (res.status === "conflict") {
      this.conflict = { server: res.board, draft };
      return { status: "conflict", conflict: this.conflict };
    }
    return { status: "error", message: res.message, code: res.code, draft };
  }

  private enqueue(run: () => Promise<SaveResult>): Promise<SaveResult> {
    this.pending += 1;
    this.notify();
    const p = this.tail.then(run).finally(() => { this.pending -= 1; this.notify(); });
    this.tail = p.catch(() => undefined);
    return p;
  }

  private notify(): void {
    this.snapshot = { board: this.board, saving: this.pending > 0, conflict: this.conflict };
    for (const fn of this.listeners) fn(this.snapshot);
  }
}
