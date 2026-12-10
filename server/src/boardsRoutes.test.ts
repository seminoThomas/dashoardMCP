import { test } from "node:test";
import assert from "node:assert/strict";
import { ApprovalStore } from "./approvals.js";
import { createApp } from "./app.js";
import type { BoardStore } from "./boardStore.js";
import { createMemoryBoardStore } from "./boardStore.js";
import type { ChatResume } from "./chatLoop.js";
import type { LlmClient } from "./helmcode.js";
import type { McpGateway } from "./mcpGateway.js";
import { ToolService } from "./toolService.js";
import type { ToolInfo } from "./tools.js";

const TOKEN = "0123456789abcdef0123";
const auth = { authorization: `Bearer ${TOKEN}` };
const info = (name: string, readOnly: boolean): ToolInfo => ({ name, domain: name.split("__")[0], description: name, inputSchema: { type: "object", properties: {} }, readOnly, async: false });

function setup(over: { gateway?: Partial<McpGateway>; boards?: BoardStore | null } = {}) {
  const gateway: McpGateway = {
    async listTools() { return [info("obs__metrics_handoff_rate", true), info("obs__errors_list", true), info("handoff__handoffs_create", false)]; },
    async callTool() { return { ok: true }; },
    ...over.gateway,
  };
  const tools = new ToolService<ChatResume>({ gateway, approvals: new ApprovalStore<ChatResume>() });
  const llm: LlmClient = { async *streamTurn() { yield { type: "text", delta: "" }; }, async listModels() { return []; } };
  const deps: Record<string, unknown> = { token: TOKEN, defaultModel: "qwen3.6", tools, llm };
  if (over.boards !== null) deps.boards = over.boards ?? createMemoryBoardStore();
  const app = createApp(deps as never);
  return { app };
}

const src = (alias: string, tool: string, rowSet: string, measures: unknown[], extra: Record<string, unknown> = {}) => ({ alias, tool, args: {}, rowSet, measures, ...extra });
const widget = (over: Record<string, unknown> = {}) => ({ title: "W", chart: "line", range: { kind: "relative", days: 7 }, key: { kind: "time", grain: "day" }, sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])], layout: { order: 0, span: 1 }, ...over });
const boardBody = (over: Record<string, unknown> = {}) => ({ name: "Operación", widgets: [widget()], ...over });

const post = (app: ReturnType<typeof setup>["app"], path: string, body: unknown, headers: Record<string, string> = auth) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const json = (app: ReturnType<typeof setup>["app"], path: string, init: RequestInit = {}, headers: Record<string, string> = auth) =>
  app.request(path, { ...init, headers: { "content-type": "application/json", ...headers, ...(init.headers as Record<string, string> ?? {}) } });

test("las 5 rutas exigen token", async () => {
  const { app } = setup();
  assert.equal((await app.request("/api/boards")).status, 401);
  assert.equal((await app.request("/api/boards", { method: "POST" })).status, 401);
  assert.equal((await app.request("/api/boards/b_x")).status, 401);
  assert.equal((await app.request("/api/boards/b_x", { method: "PUT" })).status, 401);
  assert.equal((await app.request("/api/boards/b_x", { method: "DELETE" })).status, 401);
});

test("POST crea con ejemplo completo → 201 y asigna id de widget", async () => {
  const { app } = setup();
  const res = await post(app, "/api/boards", boardBody());
  assert.equal(res.status, 201);
  const body = (await res.json()) as { board: { version: number; widgets: { id: string }[] } };
  assert.equal(body.board.version, 1);
  assert.match(body.board.widgets[0].id, /^w_[0-9a-f]{8}$/);
});

test("POST name vacío → 400 con message que empieza name:", async () => {
  const { app } = setup();
  const res = await post(app, "/api/boards", { name: "", widgets: [] });
  assert.equal(res.status, 400);
  const body = (await res.json()) as { error: string; message: string };
  assert.equal(body.error, "invalid_body");
  assert.ok(body.message.startsWith("name:"), body.message);
});

test("POST JSON inválido → 400", async () => {
  const { app } = setup();
  const res = await post(app, "/api/boards", "{not json");
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { error: string }).error, "invalid_body");
});

test("POST tool de escritura → 400", async () => {
  const { app } = setup();
  const body = boardBody({ widgets: [widget({ sources: [src("a", "handoff__handoffs_create", "data", [{ path: "x", agg: "count" }])] })] });
  const res = await post(app, "/api/boards", body);
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { message: string }).message, "La tool handoff__handoffs_create no es de solo lectura");
});

test("POST tool desconocida o catálogo caído → 201", async () => {
  const unknown = await post(setup().app, "/api/boards", boardBody({ widgets: [widget({ sources: [src("a", "obs__nueva", "data", [{ path: "x", agg: "count" }])] })] }));
  assert.equal(unknown.status, 201);
  const downApp = setup({ gateway: { async listTools() { throw new Error("caído"); } } }).app;
  assert.equal((await post(downApp, "/api/boards", boardBody())).status, 201);
});

const sixSources = () => boardBody({ widgets: [0, 1, 2].map((i) => widget({ sources: [
  src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }]),
  src("b", "obs__errors_list", "data", [{ path: "x", agg: "count" }]),
], layout: { order: i, span: 1 } })) });

test("guardar (POST y PUT) un tablero de 6 fuentes consulta el catálogo 1 sola vez", async () => {
  let calls = 0;
  const { app } = setup({ gateway: { async listTools() { calls++; return [info("obs__metrics_handoff_rate", true), info("obs__errors_list", true)]; } } });
  assert.equal((await post(app, "/api/boards", sixSources())).status, 201);
  assert.equal(calls, 1);
  const b = await newBoard(app);
  calls = 0;
  const res = await put(app, b.id, { ...sixSources(), baseVersion: 1 });
  assert.equal(res.status, 200);
  assert.ok(calls <= 1, `listTools llamado ${calls} veces`);
});

test("catálogo caído: 6 fuentes se aceptan llamando a listTools 1 sola vez (POST y PUT)", async () => {
  let calls = 0;
  const { app } = setup({ gateway: { async listTools() { calls++; throw new Error("caído"); } } });
  assert.equal((await post(app, "/api/boards", sixSources())).status, 201);
  assert.equal(calls, 1);
  const id = (await (await app.request("/api/boards", { headers: auth })).json() as { boards: { id: string }[] }).boards[0].id;
  calls = 0;
  assert.equal((await put(app, id, { ...sixSources(), baseVersion: 1 })).status, 200);
  assert.equal(calls, 1);
});

test("una tool de escritura en cualquier fuente sigue dando 400", async () => {
  const { app } = setup();
  const body = boardBody({ widgets: [widget(), widget({ sources: [
    src("a", "obs__errors_list", "data", [{ path: "x", agg: "count" }]),
    src("b", "handoff__handoffs_create", "data", [{ path: "x", agg: "count" }]),
  ] })] });
  const res = await post(app, "/api/boards", body);
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { message: string }).message, "La tool handoff__handoffs_create no es de solo lectura");
});

test("POST body demasiado grande → 413", async () => {
  const { app } = setup();
  const res = await post(app, "/api/boards", "x".repeat(300_000));
  assert.equal(res.status, 413);
  assert.equal(((await res.json()) as { error: string }).error, "payload_too_large");
});

test("POST ignora los ids de widget enviados por el cliente; PUT conserva los existentes (BRD-01)", async () => {
  const { app } = setup();
  const res = await post(app, "/api/boards", boardBody({ widgets: [widget({ id: "w_0000000f" })] }));
  assert.equal(res.status, 201);
  const b = ((await res.json()) as { board: { id: string; widgets: { id: string }[] } }).board;
  assert.match(b.widgets[0].id, /^w_[0-9a-f]{8}$/);
  assert.notEqual(b.widgets[0].id, "w_0000000f");
  const put1 = await put(app, b.id, { ...boardBody({ widgets: [widget({ id: b.widgets[0].id })] }), baseVersion: 1 });
  assert.equal(put1.status, 200);
  assert.equal(((await put1.json()) as { board: { widgets: { id: string }[] } }).board.widgets[0].id, b.widgets[0].id);
});

/** Request cuyo cuerpo revienta si alguien lo lee: demuestra que no se lee. */
const poisonedBody = (onRead: () => void, chunks = 1) => {
  let n = 0;
  return new ReadableStream<Uint8Array>({
    pull(ctrl) { onRead(); if (n++ >= chunks) { ctrl.close(); return; } ctrl.enqueue(new Uint8Array(100_000)); },
  });
};
const streamedReq = (method: string, path: string, body: ReadableStream<Uint8Array>, headers: Record<string, string>) =>
  new Request(`http://localhost${path}`, { method, headers: { "content-type": "application/json", ...auth, ...headers }, body, duplex: "half" } as RequestInit);
const streamed = (app: ReturnType<typeof setup>["app"], method: string, path: string, body: ReadableStream<Uint8Array>, headers: Record<string, string>) =>
  app.request(streamedReq(method, path, body, headers));

test("content-length ya excedido → 413 sin leer el cuerpo (POST y PUT) (BAJO-07)", async () => {
  const { app } = setup();
  const b = await newBoard(app);
  for (const [method, path] of [["POST", "/api/boards"], ["PUT", `/api/boards/${b.id}`]] as const) {
    const req = streamedReq(method, path, poisonedBody(() => undefined), { "content-length": "300000" });
    const res = await app.request(req);
    assert.equal(res.status, 413, method);
    assert.equal(((await res.json()) as { error: string }).error, "payload_too_large");
    assert.equal(req.bodyUsed, false, `${method}: no debía leerse el cuerpo`);
  }
});

test("sin content-length, el tamaño real se valida leyendo y se corta al pasar el límite (BAJO-07)", async () => {
  const { app } = setup();
  let reads = 0;
  const res = await streamed(app, "POST", "/api/boards", poisonedBody(() => reads++, 50), {});
  assert.equal(res.status, 413);
  assert.ok(reads < 10, `se leyeron ${reads} trozos de 50`);
});

test("content-length mentiroso (menor que el cuerpo real) → 413 por tamaño real", async () => {
  const { app } = setup();
  const res = await post(app, "/api/boards", "x".repeat(300_000), { ...auth, "content-length": "10" });
  assert.equal(res.status, 413);
});

test("content-length inválido se ignora y el cuerpo normal se acepta", async () => {
  const { app } = setup();
  const res = await post(app, "/api/boards", boardBody(), { ...auth, "content-length": "abc" });
  assert.equal(res.status, 201);
});

test("POST 101.º tablero → 409 limit_reached", async () => {
  const { app } = setup();
  for (let i = 0; i < 100; i++) assert.equal((await post(app, "/api/boards", boardBody({ name: `B${i}` }))).status, 201);
  const res = await post(app, "/api/boards", boardBody({ name: "101" }));
  assert.equal(res.status, 409);
  const body = (await res.json()) as { error: string; message: string };
  assert.equal(body.error, "limit_reached");
  assert.equal(body.message, "Máximo 100 tableros");
});

test("GET lista de tableros", async () => {
  const { app } = setup();
  await post(app, "/api/boards", boardBody({ name: "A" }));
  const res = await app.request("/api/boards", { headers: auth });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { boards: unknown[] };
  assert.ok(Array.isArray(body.boards) && body.boards.length === 1);
});

test("sin boards → 503 boards_unavailable", async () => {
  const { app } = setup({ boards: null });
  const res = await app.request("/api/boards", { headers: auth });
  assert.equal(res.status, 503);
  assert.equal(((await res.json()) as { error: string }).error, "boards_unavailable");
});

test("store que falla → 500 storage_error sin filtrar rutas", async () => {
  const failing: BoardStore = {
    list: async () => [], get: async () => null,
    create: async () => { throw new Error("EIO /ruta/secreta"); },
    update: async () => ({ status: "not_found" }), remove: async () => false,
  };
  const { app } = setup({ boards: failing });
  const res = await post(app, "/api/boards", boardBody());
  assert.equal(res.status, 500);
  const text = await res.text();
  assert.ok(text.includes("storage_error"));
  assert.ok(text.includes("No se pudo guardar el tablero"));
  assert.ok(!text.includes("/ruta/secreta"));
  void json;
});

test("POST args demasiado grandes → 400 y message contiene args", async () => {
  const { app } = setup();
  const body = boardBody({ widgets: [widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }], { args: { q: "x".repeat(5000) } })] })] });
  const res = await post(app, "/api/boards", body);
  assert.equal(res.status, 400);
  assert.ok(((await res.json()) as { message: string }).message.includes("args"));
});

const put = (app: ReturnType<typeof setup>["app"], id: string, body: unknown) =>
  app.request(`/api/boards/${id}`, { method: "PUT", headers: { "content-type": "application/json", ...auth }, body: JSON.stringify(body) });
const del = (app: ReturnType<typeof setup>["app"], id: string) => app.request(`/api/boards/${id}`, { method: "DELETE", headers: auth });

async function newBoard(app: ReturnType<typeof setup>["app"]): Promise<{ id: string; version: number }> {
  const res = await post(app, "/api/boards", boardBody());
  return ((await res.json()) as { board: { id: string; version: number } }).board;
}

test("GET por id: 404 y 200", async () => {
  const { app } = setup();
  assert.equal((await app.request("/api/boards/b_deadbeef", { headers: auth })).status, 404);
  const b = await newBoard(app);
  const res = await app.request(`/api/boards/${b.id}`, { headers: auth });
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { board: { id: string } }).board.id, b.id);
});

test("PUT con baseVersion correcta sube la versión", async () => {
  const { app } = setup();
  const b = await newBoard(app);
  const res = await put(app, b.id, { ...boardBody({ name: "B" }), baseVersion: 1 });
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { board: { version: number; name: string } }).board.version, 2);
});

test("PUT con versión vieja → 409 y no cambia", async () => {
  const { app } = setup();
  const b = await newBoard(app);
  await put(app, b.id, { ...boardBody({ name: "v2" }), baseVersion: 1 });
  await put(app, b.id, { ...boardBody({ name: "v3" }), baseVersion: 2 });
  const conflict = await put(app, b.id, { ...boardBody({ name: "viejo" }), baseVersion: 2 });
  assert.equal(conflict.status, 409);
  const body = (await conflict.json()) as { error: string; board: { version: number } };
  assert.equal(body.error, "version_conflict");
  assert.equal(body.board.version, 3);
  assert.equal(((await (await app.request(`/api/boards/${b.id}`, { headers: auth })).json()) as { board: { name: string } }).board.name, "v3");
});

test("PUT a id inexistente → 404", async () => {
  const { app } = setup();
  assert.equal((await put(app, "b_deadbeef", { ...boardBody(), baseVersion: 1 })).status, 404);
});

test("PUT valida baseVersion, body, tamaño y tools de escritura", async () => {
  const { app } = setup();
  const b = await newBoard(app);
  for (const baseVersion of [undefined, 0, "1"]) {
    const res = await put(app, b.id, { ...boardBody(), baseVersion });
    assert.equal(res.status, 400, String(baseVersion));
    assert.ok(((await res.json()) as { message: string }).message.startsWith("baseVersion:"));
  }
  const badBody = await put(app, b.id, { name: "", widgets: [], baseVersion: 1 });
  assert.equal(badBody.status, 400);
  assert.ok(((await badBody.json()) as { message: string }).message.startsWith("name:"));
  const big = await app.request(`/api/boards/${b.id}`, { method: "PUT", headers: { "content-type": "application/json", ...auth }, body: "x".repeat(300_000) });
  assert.equal(big.status, 413);
  const write = await put(app, b.id, { ...boardBody({ widgets: [widget({ sources: [src("a", "handoff__handoffs_create", "data", [{ path: "x", agg: "count" }])] })] }), baseVersion: 1 });
  assert.equal(write.status, 400);
});

test("DELETE borra sin versión y 404 si no existe", async () => {
  const { app } = setup();
  const b = await newBoard(app);
  const res = await del(app, b.id);
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { deleted: boolean }).deleted, true);
  assert.equal((await app.request(`/api/boards/${b.id}`, { headers: auth })).status, 404);
  assert.equal((await del(app, "b_deadbeef")).status, 404);
});

test("store que falla en update/remove → 500 storage_error", async () => {
  const throwing: BoardStore = {
    list: async () => [], get: async () => null, create: async () => { throw new Error("x"); },
    update: async () => { throw new Error("EIO /ruta/secreta"); }, remove: async () => { throw new Error("EIO /ruta/secreta"); },
  };
  const { app } = setup({ boards: throwing });
  assert.equal((await put(app, "b_11111111", { ...boardBody(), baseVersion: 1 })).status, 500);
  const res = await del(app, "b_11111111");
  assert.equal(res.status, 500);
  assert.ok(!(await res.text()).includes("/ruta/secreta"));
});
