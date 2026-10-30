import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rename as realRename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryBoardStore, makeStore, Mutex, openFileBoardStore } from "./boardStore.js";
import type { BoardInput } from "./boardSchema.js";

const tmp = () => mkdtemp(join(tmpdir(), "boards-"));
const cleanup = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 3 });

const boardInput = (over: Record<string, unknown> = {}): BoardInput => ({ name: "A", widgets: [], ...over } as unknown as BoardInput);
const widgetIn = (over: Record<string, unknown> = {}) => ({ title: "W", chart: "line", range: { kind: "relative", days: 7 }, key: { kind: "time", grain: "day" }, sources: [], layout: { order: 0, span: 1 }, ...over });

test("crear y leer", async () => {
  const store = createMemoryBoardStore({ now: () => 1_790_000_000_000 });
  const b = await store.create(boardInput({ name: "A" }));
  assert.equal(b.version, 1);
  assert.match(b.id, /^b_[0-9a-f]{8}$/);
  assert.equal(b.createdAt, b.updatedAt);
  assert.deepEqual(await store.get(b.id), b);
});

test("update sube versión y updatedAt", async () => {
  let t = 1_790_000_000_000;
  const store = createMemoryBoardStore({ now: () => (t += 1000) });
  const b = await store.create(boardInput({ name: "A" }));
  const r = await store.update(b.id, boardInput({ name: "B" }), 1);
  assert.equal(r.status, "ok");
  if (r.status === "ok") {
    assert.equal(r.board.version, 2);
    assert.equal(r.board.name, "B");
    assert.notEqual(r.board.updatedAt, b.updatedAt);
  }
});

test("conflicto de versión no cambia el almacenado", async () => {
  const store = createMemoryBoardStore({ now: () => 1_790_000_000_000 });
  const b = await store.create(boardInput({ name: "A" }));
  await store.update(b.id, boardInput({ name: "B" }), 1);
  const r = await store.update(b.id, boardInput({ name: "C" }), 1);
  assert.equal(r.status, "conflict");
  if (r.status === "conflict") assert.equal(r.board.version, 2);
  assert.equal((await store.get(b.id))!.name, "B");
});

test("not_found y remove", async () => {
  const store = createMemoryBoardStore();
  assert.deepEqual(await store.update("b_00000000", boardInput(), 1), { status: "not_found" });
  assert.equal(await store.remove("b_00000000"), false);
  const b = await store.create(boardInput());
  assert.equal(await store.remove(b.id), true);
  assert.equal(await store.get(b.id), null);
});

test("ids de widget: create los asigna siempre el servidor y descarta los del cliente (BRD-01)", async () => {
  const store = createMemoryBoardStore();
  const b = await store.create(boardInput({ widgets: [widgetIn(), widgetIn(), widgetIn({ id: "w_0000000f" })] }));
  for (const w of b.widgets) assert.match(w.id, /^w_[0-9a-f]{8}$/);
  assert.equal(new Set(b.widgets.map((w) => w.id)).size, 3);
  assert.notEqual(b.widgets[2].id, "w_0000000f");
});

test("ids de widget: update asigna los faltantes y conserva los presentes", async () => {
  const store = createMemoryBoardStore();
  const b = await store.create(boardInput({ widgets: [widgetIn()] }));
  const keep = b.widgets[0].id;
  const r = await store.update(b.id, boardInput({ widgets: [widgetIn({ id: keep }), widgetIn()] }), 1);
  assert.equal(r.status, "ok");
  if (r.status === "ok") {
    assert.equal(r.board.widgets[0].id, keep);
    assert.match(r.board.widgets[1].id, /^w_[0-9a-f]{8}$/);
    assert.notEqual(r.board.widgets[1].id, keep);
  }
});

test("límite de 100 tableros", async () => {
  const store = createMemoryBoardStore();
  for (let i = 0; i < 100; i++) await store.create(boardInput({ name: `B${i}` }));
  await assert.rejects(() => store.create(boardInput({ name: "101" })), { message: "limit:boards" });
});

test("list ordena por updatedAt desc y name asc", async () => {
  let t = 1_790_000_000_000;
  const store = createMemoryBoardStore({ now: () => (t += 1000) });
  await store.create(boardInput({ name: "B" }));
  await store.create(boardInput({ name: "A" }));
  assert.deepEqual((await store.list()).map((b) => b.name), ["A", "B"]);
  const fixed = createMemoryBoardStore({ now: () => 1_790_000_000_000 });
  const b = await fixed.create(boardInput({ name: "X" }));
  assert.deepEqual(await fixed.list(), [{ id: b.id, name: "X", version: 1, updatedAt: b.updatedAt, widgetCount: 0 }]);
});

test("las lecturas devuelven copias", async () => {
  const store = createMemoryBoardStore();
  const b = await store.create(boardInput({ name: "A" }));
  const got = (await store.get(b.id))!;
  got.name = "MUTADO";
  assert.equal((await store.get(b.id))!.name, "A");
  const list = await store.list();
  list[0].name = "MUTADO";
  assert.equal((await store.list())[0].name, "A");
});

test("Mutex: una tarea que rechaza no rompe la cola", async () => {
  const m = new Mutex();
  await assert.rejects(() => m.run(async () => { throw new Error("boom"); }));
  assert.equal(await m.run(async () => 42), 42);
});

test("makeStore con persist que falla no avanza el estado", async () => {
  let fail = true;
  const store = makeStore({ schemaVersion: 1, boards: [] }, async () => { if (fail) throw new Error("EIO"); });
  await assert.rejects(() => store.create(boardInput({ name: "A" })));
  assert.deepEqual(await store.list(), []);
  fail = false;
  const b = await store.create(boardInput({ name: "A" }));
  assert.equal(b.name, "A");
});

test("openFileBoardStore: archivo ausente arranca vacío sin crear archivo", async () => {
  const dir = await tmp();
  try {
    const store = await openFileBoardStore({ dir });
    assert.deepEqual(await store.list(), []);
    assert.equal(existsSync(join(dir, "boards.json")), false);
  } finally { await cleanup(dir); }
});

test("openFileBoardStore: JSON truncado se aparta con una línea de log", async () => {
  const dir = await tmp();
  try {
    const raw = '{ "schemaVersion": 1, "boards": [ ';
    await writeFile(join(dir, "boards.json"), raw, "utf8");
    const logs: string[] = [];
    const store = await openFileBoardStore({ dir, now: () => 123456789, log: (m) => logs.push(m) });
    assert.deepEqual(await store.list(), []);
    assert.equal(logs.length, 1);
    assert.equal(logs[0], "[boards] boards.json inválido; movido a boards.corrupt-123456789.json y se arranca vacío");
    assert.equal(await readFile(join(dir, "boards.corrupt-123456789.json"), "utf8"), raw);
    assert.ok(!logs[0].includes("schemaVersion"));
  } finally { await cleanup(dir); }
});

test("openFileBoardStore: esquema inválido o versión futura se apartan", async () => {
  for (const bad of ['{"schemaVersion":1,"boards":[{"id":"x"}]}', '{"schemaVersion":2,"boards":[]}']) {
    const dir = await tmp();
    try {
      await writeFile(join(dir, "boards.json"), bad, "utf8");
      const logs: string[] = [];
      const store = await openFileBoardStore({ dir, now: () => 1, log: (m) => logs.push(m) });
      assert.deepEqual(await store.list(), []);
      assert.equal(logs.length, 1, bad);
    } finally { await cleanup(dir); }
  }
});

test("openFileBoardStore: archivo válido previo se carga", async () => {
  const dir = await tmp();
  try {
    const iso = "2026-10-01T00:00:00.000Z";
    const file = { schemaVersion: 1, boards: [{ id: "b_8f2a91c3", name: "X", version: 1, createdAt: iso, updatedAt: iso, widgets: [] }] };
    await writeFile(join(dir, "boards.json"), JSON.stringify(file), "utf8");
    const store = await openFileBoardStore({ dir, log: () => undefined });
    assert.deepEqual((await store.list()).map((b) => b.name), ["X"]);
  } finally { await cleanup(dir); }
});

test("openFileBoardStore: si el rename de apartado falla con EIO, rechaza", async () => {
  const dir = await tmp();
  try {
    await writeFile(join(dir, "boards.json"), "{bad", "utf8");
    const eio = Object.assign(new Error("EIO"), { code: "EIO" });
    await assert.rejects(() => openFileBoardStore({ dir, fs: { rename: async () => { throw eio; } }, log: () => undefined }));
  } finally { await cleanup(dir); }
});

test("openFileBoardStore: dir inexistente arranca vacío", async () => {
  const base = await tmp();
  try {
    const store = await openFileBoardStore({ dir: join(base, "sub", "deep"), log: () => undefined });
    assert.deepEqual(await store.list(), []);
  } finally { await cleanup(base); }
});

const iso = "2026-10-01T00:00:00.000Z";
const prevFile = { schemaVersion: 1, boards: [{ id: "b_11111111", name: "Prev", version: 1, createdAt: iso, updatedAt: iso, widgets: [] }] };

test("escritura atómica: .bak con el contenido anterior y sin tmp", async () => {
  const dir = await tmp();
  try {
    const prevText = JSON.stringify(prevFile, null, 2);
    await writeFile(join(dir, "boards.json"), prevText, "utf8");
    const store = await openFileBoardStore({ dir, log: () => undefined });
    await store.create(boardInput({ name: "Nuevo" }));
    const parsed = JSON.parse(await readFile(join(dir, "boards.json"), "utf8")) as { boards: unknown[] };
    assert.equal(parsed.boards.length, 2);
    assert.equal(await readFile(join(dir, "boards.json.bak"), "utf8"), prevText);
    assert.ok(!(await readdir(dir)).some((f) => f.includes(".tmp-")));
  } finally { await cleanup(dir); }
});

test("primera escritura sin archivo previo no genera .bak", async () => {
  const dir = await tmp();
  try {
    const store = await openFileBoardStore({ dir, log: () => undefined });
    await store.create(boardInput({ name: "A" }));
    assert.equal(existsSync(join(dir, "boards.json.bak")), false);
  } finally { await cleanup(dir); }
});

test("fallo en rename conserva el archivo previo y no avanza el estado", async () => {
  const dir = await tmp();
  try {
    const prevText = JSON.stringify(prevFile, null, 2);
    await writeFile(join(dir, "boards.json"), prevText, "utf8");
    const eio = Object.assign(new Error("boom"), { code: "EIO" });
    const store = await openFileBoardStore({ dir, fs: { rename: async () => { throw eio; } }, log: () => undefined });
    await assert.rejects(() => store.create(boardInput({ name: "Nuevo" })));
    assert.equal(await readFile(join(dir, "boards.json"), "utf8"), prevText);
    assert.deepEqual((await store.list()).map((b) => b.name), ["Prev"]);
    assert.ok(!(await readdir(dir)).some((f) => f.includes(".tmp-")));
  } finally { await cleanup(dir); }
});

test("persiste entre reinicios", async () => {
  const dir = await tmp();
  try {
    const s1 = await openFileBoardStore({ dir, log: () => undefined });
    const b = await s1.create(boardInput({ name: "X" }));
    const s2 = await openFileBoardStore({ dir, log: () => undefined });
    const found = (await s2.list()).find((x) => x.id === b.id);
    assert.equal(found?.version, 1);
    assert.equal(found?.name, "X");
  } finally { await cleanup(dir); }
});

test("dir inexistente se crea recursivamente al escribir", async () => {
  const base = await tmp();
  try {
    const dir = join(base, "sub", "deep");
    const store = await openFileBoardStore({ dir, log: () => undefined });
    await store.create(boardInput({ name: "A" }));
    assert.equal(existsSync(join(dir, "boards.json")), true);
  } finally { await cleanup(base); }
});

test("JSON con indentación de 2 espacios", async () => {
  const dir = await tmp();
  try {
    const store = await openFileBoardStore({ dir, log: () => undefined });
    await store.create(boardInput({ name: "A" }));
    const text = await readFile(join(dir, "boards.json"), "utf8");
    assert.ok(text.includes('\n  "schemaVersion"'));
    assert.equal(text, JSON.stringify(JSON.parse(text), null, 2));
  } finally { await cleanup(dir); }
});

const errno = (code: string) => Object.assign(new Error(code), { code });

test("reintentos: EPERM dos veces y luego éxito", async () => {
  const dir = await tmp();
  try {
    const sleeps: number[] = [];
    let calls = 0;
    const store = await openFileBoardStore({
      dir, log: () => undefined, sleep: async (ms) => { sleeps.push(ms); },
      fs: { rename: async (a, b) => { calls++; if (calls <= 2) throw errno("EPERM"); await realRename(a, b); } },
    });
    await store.create(boardInput({ name: "A" }));
    assert.equal(calls, 3);
    assert.deepEqual(sleeps, [20, 40]);
  } finally { await cleanup(dir); }
});

test("reintentos: EBUSY siempre rechaza tras 5 intentos", async () => {
  const dir = await tmp();
  try {
    const sleeps: number[] = [];
    const store = await openFileBoardStore({ dir, log: () => undefined, sleep: async (ms) => { sleeps.push(ms); }, fs: { rename: async () => { throw errno("EBUSY"); } } });
    await assert.rejects(() => store.create(boardInput({ name: "A" })));
    assert.deepEqual(sleeps, [20, 40, 80, 160]);
    assert.deepEqual(await store.list(), []);
  } finally { await cleanup(dir); }
});

test("reintentos: EIO se intenta una sola vez", async () => {
  const dir = await tmp();
  try {
    const sleeps: number[] = [];
    let calls = 0;
    const store = await openFileBoardStore({ dir, log: () => undefined, sleep: async (ms) => { sleeps.push(ms); }, fs: { rename: async () => { calls++; throw errno("EIO"); } } });
    await assert.rejects(() => store.create(boardInput({ name: "A" })));
    assert.equal(calls, 1);
    assert.deepEqual(sleeps, []);
  } finally { await cleanup(dir); }
});

test("fsync del temporal antes del rename (BAJO-05)", async () => {
  const dir = await tmp();
  try {
    const calls: string[] = [];
    const store = await openFileBoardStore({
      dir, log: () => undefined,
      fs: {
        fsync: async (p) => { calls.push(`fsync:${p.includes(".tmp-") ? "tmp" : "otro"}`); },
        rename: async (a, b) => { calls.push("rename"); await realRename(a, b); },
      },
    });
    await store.create(boardInput({ name: "A" }));
    assert.deepEqual(calls, ["fsync:tmp", "rename"]);
  } finally { await cleanup(dir); }
});

test("si fsync falla, no se renombra, se limpia el tmp y el estado no avanza", async () => {
  const dir = await tmp();
  try {
    let renamed = false;
    const store = await openFileBoardStore({
      dir, log: () => undefined,
      fs: { fsync: async () => { throw errno("EIO"); }, rename: async (a, b) => { renamed = true; await realRename(a, b); } },
    });
    await assert.rejects(() => store.create(boardInput({ name: "A" })));
    assert.equal(renamed, false);
    assert.deepEqual(await store.list(), []);
    assert.ok(!(await readdir(dir)).some((f) => f.includes(".tmp-")));
  } finally { await cleanup(dir); }
});

test("lectura inicial: reintenta ante EBUSY y luego carga (BAJO-06)", async () => {
  const dir = await tmp();
  try {
    await writeFile(join(dir, "boards.json"), JSON.stringify(prevFile), "utf8");
    const sleeps: number[] = [];
    let reads = 0;
    const store = await openFileBoardStore({
      dir, log: () => undefined, sleep: async (ms) => { sleeps.push(ms); },
      fs: { readFile: async (p, e) => { reads++; if (reads <= 2) throw errno("EBUSY"); return readFile(p, e); } },
    });
    assert.deepEqual((await store.list()).map((b) => b.name), ["Prev"]);
    assert.equal(reads, 3);
    assert.deepEqual(sleeps, [20, 40]);
  } finally { await cleanup(dir); }
});

test("lectura inicial: EPERM persistente rechaza y ENOENT no reintenta", async () => {
  const dir = await tmp();
  try {
    const sleeps: number[] = [];
    await assert.rejects(() => openFileBoardStore({ dir, log: () => undefined, sleep: async (ms) => { sleeps.push(ms); }, fs: { readFile: async () => { throw errno("EPERM"); } } }));
    assert.deepEqual(sleeps, [20, 40, 80, 160]);
    const sleeps2: number[] = [];
    const store = await openFileBoardStore({ dir, log: () => undefined, sleep: async (ms) => { sleeps2.push(ms); } });
    assert.deepEqual(await store.list(), []);
    assert.deepEqual(sleeps2, []);
  } finally { await cleanup(dir); }
});

test("al arrancar se borran los *.tmp-* huérfanos de otros procesos y nada más (BAJO-06)", async () => {
  const dir = await tmp();
  try {
    const own = `boards.json.tmp-${process.pid}-aaaaaaaa`;
    const names = ["boards.json.tmp-99999999-deadbeef", "boards.json.tmp-1-00000000", own, "boards.json", "boards.json.bak", "boards.corrupt-1.json", "otro.txt"];
    for (const n of names) await writeFile(join(dir, n), n === "boards.json" ? JSON.stringify(prevFile) : "x", "utf8");
    await openFileBoardStore({ dir, log: () => undefined });
    assert.deepEqual((await readdir(dir)).sort(), [own, "boards.json", "boards.json.bak", "boards.corrupt-1.json", "otro.txt"].sort());
  } finally { await cleanup(dir); }
});

test("la limpieza de huérfanos tolera dir ausente y errores de rm", async () => {
  const base = await tmp();
  try {
    await openFileBoardStore({ dir: join(base, "no", "existe"), log: () => undefined });
    const dir = await tmp();
    try {
      await writeFile(join(dir, "boards.json.tmp-99999999-deadbeef"), "x", "utf8");
      const store = await openFileBoardStore({ dir, log: () => undefined, fs: { rm: async () => { throw errno("EPERM"); } } });
      assert.deepEqual(await store.list(), []);
    } finally { await cleanup(dir); }
  } finally { await cleanup(base); }
});

test("la cola sobrevive a un fallo", async () => {
  const dir = await tmp();
  try {
    let n = 0;
    const store = await openFileBoardStore({ dir, log: () => undefined, sleep: async () => undefined, fs: { rename: async (a, b) => { if (n++ < 5) throw errno("EBUSY"); await realRename(a, b); } } });
    await assert.rejects(() => store.create(boardInput({ name: "A" })));
    await store.create(boardInput({ name: "B" }));
    assert.deepEqual((await store.list()).map((b) => b.name), ["B"]);
  } finally { await cleanup(dir); }
});

test("concurrencia: uno gana (version 2) y el otro da conflicto", async () => {
  const dir = await tmp();
  try {
    const store = await openFileBoardStore({ dir, log: () => undefined });
    const b = await store.create(boardInput({ name: "A" }));
    const [r1, r2] = await Promise.all([
      store.update(b.id, boardInput({ name: "X" }), 1),
      store.update(b.id, boardInput({ name: "Y" }), 1),
    ]);
    assert.equal([r1.status, r2.status].filter((s) => s === "ok").length, 1);
    assert.equal([r1.status, r2.status].filter((s) => s === "conflict").length, 1);
    assert.equal((await store.get(b.id))!.version, 2);
  } finally { await cleanup(dir); }
});

test("las lecturas no esperan al mutex", async () => {
  const dir = await tmp();
  try {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const store = await openFileBoardStore({ dir, log: () => undefined, fs: { rename: async () => { await gate; } } });
    const creating = store.create(boardInput({ name: "A" }));
    const l = await store.list();
    assert.deepEqual(l, []);
    release();
    await creating;
  } finally { await cleanup(dir); }
});
