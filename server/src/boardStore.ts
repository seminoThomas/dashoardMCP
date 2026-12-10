import { randomBytes } from "node:crypto";
import * as fsp from "node:fs/promises";
import { join } from "node:path";
import { LIMITS, boardsFileSchema, type Board, type BoardInput, type BoardSummary, type BoardsFile, type WidgetConfig } from "./boardSchema.js";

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
      const board: Board = { id: newId(), name: input.name, version: 1, createdAt: at, updatedAt: at, widgets: withIds(input.widgets.map(({ id: _clientId, ...rest }) => rest)) };   // BRD-01: en POST los ids los asigna SIEMPRE el servidor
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

export type FsOps = {
  readFile(p: string, enc: "utf8"): Promise<string>;
  writeFile(p: string, data: string, enc: "utf8"): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  copyFile(from: string, to: string): Promise<void>;
  rm(p: string, o?: { force?: boolean }): Promise<void>;
  mkdir(p: string, o: { recursive: true }): Promise<unknown>;
  fsync(p: string): Promise<void>;
  readdir(p: string): Promise<string[]>;
};
const defaultFs: FsOps = { readFile: (p, e) => fsp.readFile(p, e), writeFile: (p, d, e) => fsp.writeFile(p, d, e), rename: (a, b) => fsp.rename(a, b),
  copyFile: (a, b) => fsp.copyFile(a, b), rm: (p, o) => fsp.rm(p, o), mkdir: (p, o) => fsp.mkdir(p, o),
  fsync: async (p) => { const h = await fsp.open(p, "r+"); try { await h.sync(); } finally { await h.close(); } }, readdir: (p) => fsp.readdir(p) };
const RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
export async function withRetry<T>(fn: () => Promise<T>, sleep: (ms: number) => Promise<void>, attempts = 5, baseMs = 20): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? "";
      if (i >= attempts - 1 || !RETRY_CODES.has(code)) throw err;
      await sleep(baseMs * 2 ** i);          // 20, 40, 80, 160
    }
  }
}
export type FileStoreOpts = { dir: string; now?: () => number; fs?: Partial<FsOps>; sleep?: (ms: number) => Promise<void>; log?: (msg: string) => void };

/** Borra los boards.json.tmp-* de procesos que murieron a mitad de una escritura (los del pid actual no se tocan). Best-effort. */
async function removeOrphanTemps(fs: FsOps, dir: string): Promise<void> {
  let names: string[];
  try { names = await fs.readdir(dir); } catch { return; }
  const own = `boards.json.tmp-${process.pid}-`;
  for (const n of names) {
    if (n.startsWith("boards.json.tmp-") && !n.startsWith(own)) await fs.rm(join(dir, n), { force: true }).catch(() => undefined);
  }
}

export async function openFileBoardStore(opts: FileStoreOpts): Promise<BoardStore> {
  const fs: FsOps = { ...defaultFs, ...opts.fs };
  const now = opts.now ?? Date.now;
  const log = opts.log ?? ((m: string) => console.warn(m));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const target = join(opts.dir, "boards.json");
  let initial: BoardsFile = { schemaVersion: 1, boards: [] };
  let raw: string | null = null;
  try { raw = await withRetry(() => fs.readFile(target, "utf8"), sleep); }
  catch (err) { if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err; }
  await removeOrphanTemps(fs, opts.dir);
  if (raw !== null) {
    let valid = false;
    try { const p = boardsFileSchema.safeParse(JSON.parse(raw)); if (p.success) { initial = p.data; valid = true; } } catch { /* JSON inválido */ }
    if (!valid) {
      const name = `boards.corrupt-${now()}.json`;
      await withRetry(() => fs.rename(target, join(opts.dir, name)), sleep);    // si falla, rechaza: no se arranca pisando
      log(`[boards] boards.json inválido; movido a ${name} y se arranca vacío`);
    }
  }
  const persist = async (next: BoardsFile): Promise<void> => {
    await fs.mkdir(opts.dir, { recursive: true });
    const text = JSON.stringify(next, null, 2);
    const tmp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
    try {
      await fs.writeFile(tmp, text, "utf8");
      await fs.fsync(tmp);                           // a disco ANTES del rename: un corte no deja boards.json truncado
      await withRetry(() => fs.copyFile(target, `${target}.bak`).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; }), sleep);
      await withRetry(() => fs.rename(tmp, target), sleep);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;                                     // el original queda intacto; el estado en memoria no cambia
    }
  };
  return makeStore(initial, persist, { now });
}
