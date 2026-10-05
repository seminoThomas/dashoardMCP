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

test("POST body demasiado grande → 413", async () => {
  const { app } = setup();
  const res = await post(app, "/api/boards", "x".repeat(300_000));
  assert.equal(res.status, 413);
  assert.equal(((await res.json()) as { error: string }).error, "payload_too_large");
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
