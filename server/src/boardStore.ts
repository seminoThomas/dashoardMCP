import { randomBytes } from "node:crypto";
import { LIMITS, type Board, type BoardInput, type BoardSummary, type BoardsFile, type WidgetConfig } from "./boardSchema.js";

export type UpdateResult = { status: "ok"; board: Board } | { status: "not_found" } | { status: "conflict"; board: Board };
export interface BoardStore {
  list(): Promise<BoardSummary[]>;                 // updatedAt desc, luego name asc
  get(id: string): Promise<Board | null>;
  create(input: BoardInput): Promise<Board>;       // version 1; lanza Error("limit:boards") si ya hay 100
  update(id: string, input: BoardInput, baseVersion: number): Promise<UpdateResult>;
  remove(id: string): Promise<boolean>;
}
export type StoreOpts = { now?: () => number; newId?: () => string };
const hex8 = () => randomBytes(4).toString("hex");

/** Cola de promesas: serializa las mutaciones; un fallo NO rompe la cola. */
export class Mutex {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(fn);
    this.tail = result.catch(() => undefined);
    return result;
  }
}

/** Lógica de negocio sobre un estado + una función `persist`. Cada mutación trabaja sobre una COPIA y solo se adopta si persist() tuvo éxito. */
export function makeStore(initial: BoardsFile, persist: (next: BoardsFile) => Promise<void>, opts: StoreOpts = {}): BoardStore {
  const now = opts.now ?? Date.now;
  const newId = opts.newId ?? (() => `b_${hex8()}`);
  let state: BoardsFile = structuredClone(initial);
  const mutex = new Mutex();
  const commit = async (next: BoardsFile) => { await persist(structuredClone(next)); state = next; };
  const withIds = (widgets: BoardInput["widgets"]): WidgetConfig[] => {
    const used = new Set(widgets.flatMap((w) => (w.id ? [w.id] : [])));
    return widgets.map((w) => {
      if (w.id) return w as WidgetConfig;
      let id = ""; do { id = `w_${hex8()}`; } while (used.has(id));
      used.add(id);
      return { ...w, id };
    });
  };
  return {
    async list() {
      return state.boards.map((b) => ({ id: b.id, name: b.name, version: b.version, updatedAt: b.updatedAt, widgetCount: b.widgets.length }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name));
    },
    async get(id) { const b = state.boards.find((x) => x.id === id); return b ? structuredClone(b) : null; },
    create: (input) => mutex.run(async () => {
      if (state.boards.length >= LIMITS.maxBoards) throw new Error("limit:boards");
      const at = new Date(now()).toISOString();
      const board: Board = { id: newId(), name: input.name, version: 1, createdAt: at, updatedAt: at, widgets: withIds(input.widgets) };
      await commit({ ...state, boards: [...state.boards, board] });
      return structuredClone(board);
    }),
    update: (id, input, baseVersion) => mutex.run(async (): Promise<UpdateResult> => {
      const prev = state.boards.find((b) => b.id === id);
      if (!prev) return { status: "not_found" };
      if (prev.version !== baseVersion) return { status: "conflict", board: structuredClone(prev) };
      const board: Board = { ...prev, name: input.name, widgets: withIds(input.widgets), version: prev.version + 1, updatedAt: new Date(now()).toISOString() };
      await commit({ ...state, boards: state.boards.map((b) => (b.id === id ? board : b)) });
      return { status: "ok", board: structuredClone(board) };
    }),
    remove: (id) => mutex.run(async () => {
      if (!state.boards.some((b) => b.id === id)) return false;
      await commit({ ...state, boards: state.boards.filter((b) => b.id !== id) });
      return true;
    }),
  };
}
export const createMemoryBoardStore = (opts: StoreOpts = {}): BoardStore => makeStore({ schemaVersion: 1, boards: [] }, async () => undefined, opts);
