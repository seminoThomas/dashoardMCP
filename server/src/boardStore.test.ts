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

test("ids de widget: se asignan los faltantes y se conservan los presentes", async () => {
  const store = createMemoryBoardStore();
  const b = await store.create(boardInput({ widgets: [widgetIn(), widgetIn(), widgetIn({ id: "w_0000000f" })] }));
  assert.match(b.widgets[0].id, /^w_[0-9a-f]{8}$/);
  assert.match(b.widgets[1].id, /^w_[0-9a-f]{8}$/);
  assert.notEqual(b.widgets[0].id, b.widgets[1].id);
  assert.equal(b.widgets[2].id, "w_0000000f");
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
