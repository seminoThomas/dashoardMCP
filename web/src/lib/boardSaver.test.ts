import { test } from "node:test";
import assert from "node:assert/strict";
import { BoardSaver, type PutResult } from "./boardSaver";
import type { Board, BoardInput } from "./boardTypes";

const board = (version: number, name = "T", widgets: unknown[] = []): Board =>
  ({ id: "b1", name, widgets, version, createdAt: "x", updatedAt: "x" }) as unknown as Board;

const w = (id: string) => ({ id }) as never;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

type Call = { id: string; input: BoardInput; baseVersion: number; d: ReturnType<typeof deferred<PutResult>> };
function fakePut() {
  const calls: Call[] = [];
  const put = (id: string, input: BoardInput, baseVersion: number) => {
    const d = deferred<PutResult>();
    calls.push({ id, input, baseVersion, d });
    return d.promise;
  };
  return { calls, put };
}
const tick = () => new Promise((r) => setImmediate(r));

test("dos cambios con el primero en vuelo: el 2.º PUT usa la versión devuelta por el 1.º y lleva AMBOS cambios", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  const r2 = s.save((c) => ({ ...c, widgets: [...c.widgets, w("w1")] }));
  await tick();
  assert.equal(calls.length, 1, "el 2.º guardado espera al 1.º");
  assert.equal(calls[0].baseVersion, 1);
  calls[0].d.resolve({ status: "ok", board: board(2, "A") });
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].baseVersion, 2);
  assert.equal(calls[1].input.name, "A");
  assert.deepEqual(calls[1].input.widgets, [w("w1")]);
  calls[1].d.resolve({ status: "ok", board: board(3, "A", [w("w1")]) });
  assert.equal((await r1).status, "ok");
  assert.equal((await r2).status, "ok");
  assert.equal(s.getState().board?.version, 3);
});

test("409 en el 1.º: conflicto con el borrador completo; el cambio encolado se pliega al borrador y no se envía", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  const r2 = s.save((c) => ({ ...c, widgets: [...c.widgets, w("w1")] }));
  await tick();
  const server = board(5, "Otro");
  calls[0].d.resolve({ status: "conflict", board: server });
  const res1 = await r1;
  const res2 = await r2;
  assert.equal(calls.length, 1);
  assert.equal(res1.status, "conflict");
  assert.equal(res2.status, "conflict");
  const st = s.getState();
  assert.equal(st.conflict?.server, server);
  assert.equal(st.conflict?.draft.name, "A");
  assert.deepEqual(st.conflict?.draft.widgets, [w("w1")]);
  assert.equal(st.saving, false);
});

test("sobrescribir que vuelve a dar 409: vuelve a quedar en conflicto con el borrador intacto", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  await tick();
  calls[0].d.resolve({ status: "conflict", board: board(4, "S1") });
  await r1;
  const o = s.overwrite();
  await tick();
  assert.equal(calls[1].baseVersion, 4);
  assert.equal(calls[1].input.name, "A");
  const server2 = board(6, "S2");
  calls[1].d.resolve({ status: "conflict", board: server2 });
  assert.equal((await o).status, "conflict");
  const st = s.getState();
  assert.equal(st.conflict?.server, server2);
  assert.equal(st.conflict?.draft.name, "A");
  // y un tercer intento usa la versión nueva del servidor
  const o2 = s.overwrite();
  await tick();
  assert.equal(calls[2].baseVersion, 6);
  calls[2].d.resolve({ status: "ok", board: board(7, "A") });
  assert.equal((await o2).status, "ok");
});

test("éxito tras sobrescribir: actualiza la versión y limpia el conflicto", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(3));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  await tick();
  calls[0].d.resolve({ status: "conflict", board: board(4, "S") });
  await r1;
  const o = s.overwrite();
  await tick();
  calls[1].d.resolve({ status: "ok", board: board(5, "A") });
  await o;
  const st = s.getState();
  assert.equal(st.board?.version, 5);
  assert.equal(st.conflict, null);
});

test("error de red/500: devuelve el borrador, mantiene la última versión confirmada y la cola sigue", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  await tick();
  calls[0].d.resolve({ status: "error", message: "HTTP 500" });
  const res = await r1;
  assert.equal(res.status, "error");
  assert.equal(res.status === "error" && res.message, "HTTP 500");
  assert.equal(res.status === "error" && res.draft.name, "A");
  assert.equal(s.getState().board?.version, 1);
  assert.equal(s.getState().conflict, null);
  const r2 = s.save((c) => ({ ...c, name: "B" }));
  await tick();
  assert.equal(calls[1].baseVersion, 1);
  calls[1].d.resolve({ status: "ok", board: board(2, "B") });
  assert.equal((await r2).status, "ok");
});

test("put que rechaza o lanza: save resuelve error con el borrador y saving vuelve a false", async () => {
  for (const mode of ["reject", "throw"] as const) {
    const s = new BoardSaver(mode === "reject" ? () => Promise.reject(new Error("red caída")) : () => { throw new Error("red caída"); });
    s.load(board(1));
    const res = await s.save((c) => ({ ...c, name: "A" }));
    assert.equal(res.status, "error");
    assert.equal(res.status === "error" && res.message, "red caída");
    assert.equal(res.status === "error" && res.draft.name, "A");
    assert.equal(s.getState().saving, false);
    assert.equal(s.getState().board?.version, 1);
  }
});

test("error en el PUT 1 con el cambio 2 encolado: el PUT 2 nunca se envía y ambos resuelven con el borrador con AMBOS cambios", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  const r2 = s.save((c) => ({ ...c, widgets: [...c.widgets, w("w1")] }));
  await tick();
  calls[0].d.resolve({ status: "error", message: "HTTP 500" });
  const [a, b] = await Promise.all([r1, r2]);
  await tick();
  assert.equal(calls.length, 1, "el PUT 2 no se envía");
  for (const r of [a, b]) {
    assert.equal(r.status, "error");
    assert.equal(r.status === "error" && r.message, "HTTP 500");
    assert.equal(r.status === "error" && r.draft.name, "A");
    assert.deepEqual(r.status === "error" && r.draft.widgets, [w("w1")]);
  }
  assert.equal(s.getState().saving, false);
  // un guardado nuevo funciona sobre la última versión confirmada
  const r3 = s.save((c) => ({ ...c, name: "C" }));
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].baseVersion, 1);
  assert.equal(calls[1].input.name, "C");
  assert.deepEqual(calls[1].input.widgets, []);
  calls[1].d.resolve({ status: "ok", board: board(2, "C") });
  assert.equal((await r3).status, "ok");
  assert.equal(s.getState().board?.version, 2);
});

test("save con un conflicto activo: no envía y suma el cambio al borrador del conflicto", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  await tick();
  calls[0].d.resolve({ status: "conflict", board: board(2, "S") });
  await r1;
  const res = await s.save((c) => ({ ...c, widgets: [...c.widgets, w("w9")] }));
  assert.equal(calls.length, 1);
  assert.equal(res.status, "conflict");
  assert.equal(s.getState().conflict?.draft.name, "A");
  assert.deepEqual(s.getState().conflict?.draft.widgets, [w("w9")]);
  assert.equal(s.getState().saving, false);
});

const boom = (): never => { throw new Error("boom"); };

test("PUT 1 falla y un change encolado lanza: todo resuelve, saving false, sin más PUTs, el borrador conserva el otro cambio", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  const r2 = s.save(boom);
  const r3 = s.save((c) => ({ ...c, widgets: [...c.widgets, w("w3")] }));
  await tick();
  calls[0].d.resolve({ status: "error", message: "HTTP 500" });
  const [a, b, c] = await Promise.all([r1, r2, r3]);
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(s.getState().saving, false);
  for (const r of [a, c]) {
    assert.equal(r.status === "error" && r.message, "HTTP 500");
    assert.equal(r.status === "error" && r.draft.name, "A");
    assert.deepEqual(r.status === "error" && r.draft.widgets, [w("w3")]);
  }
  assert.equal(b.status === "error" && b.message, "boom");
  assert.deepEqual(b.status === "error" && b.draft.widgets, [w("w3")]);
});

test("un change que lanza en el camino normal resuelve su save con error y no bloquea al siguiente", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save(boom);
  const r2 = s.save((c) => ({ ...c, name: "B" }));
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].baseVersion, 1);
  assert.equal(calls[0].input.name, "B");
  calls[0].d.resolve({ status: "ok", board: board(2, "B") });
  const [a, b] = await Promise.all([r1, r2]);
  assert.equal(a.status === "error" && a.message, "boom");
  assert.equal(b.status, "ok");
  assert.equal(s.getState().saving, false);
});

test("un change que lanza con un conflicto activo no se cuelga y no toca el borrador del conflicto", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  await tick();
  calls[0].d.resolve({ status: "conflict", board: board(2, "S") });
  await r1;
  const res = await s.save(boom);
  assert.equal(res.status === "error" && res.message, "boom");
  assert.equal(s.getState().conflict?.draft.name, "A");
  assert.equal(s.getState().saving, false);
  assert.equal(calls.length, 1);
});

test("sobrescribir con error de red conserva el conflicto y el borrador", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  await tick();
  calls[0].d.resolve({ status: "conflict", board: board(2, "S") });
  await r1;
  const o = s.overwrite();
  await tick();
  calls[1].d.resolve({ status: "error", message: "caído" });
  assert.equal((await o).status, "error");
  assert.equal(s.getState().conflict?.draft.name, "A");
});

test("saving es true solo mientras hay un PUT en vuelo y notifica los cambios", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  const seen: boolean[] = [];
  s.subscribe((st) => seen.push(st.saving));
  s.load(board(1));
  assert.equal(s.getState().saving, false);
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  assert.equal(s.getState().saving, true);
  await tick();
  assert.equal(s.getState().saving, true);
  calls[0].d.resolve({ status: "ok", board: board(2, "A") });
  await r1;
  assert.equal(s.getState().saving, false);
  assert.ok(seen.includes(true) && seen[seen.length - 1] === false);
});

test("useServer reemplaza el tablero por el del servidor y descarta el borrador", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  await tick();
  const server = board(2, "S");
  calls[0].d.resolve({ status: "conflict", board: server });
  await r1;
  s.useServer();
  assert.equal(s.getState().board, server);
  assert.equal(s.getState().conflict, null);
});

test("load descarta resultados de PUTs de un tablero anterior", async () => {
  const { calls, put } = fakePut();
  const s = new BoardSaver(put);
  s.load(board(1));
  const r1 = s.save((c) => ({ ...c, name: "A" }));
  await tick();
  s.load({ ...board(1), id: "b2" } as Board);
  calls[0].d.resolve({ status: "ok", board: board(2, "A") });
  assert.equal((await r1).status, "stale");
  assert.equal(s.getState().board?.id, "b2");
});
