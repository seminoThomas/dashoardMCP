import { timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { boardInputSchema, LIMITS, type BoardInput } from "./boardSchema.js";
import type { BoardStore } from "./boardStore.js";
import { newChat, resumeChat, runChat, type ChatDeps, type ChatEvent, type ChatResume } from "./chatLoop.js";
import type { LlmClient } from "./helmcode.js";
import { redactSecrets } from "./redact.js";
import type { ToolService } from "./toolService.js";
import type { ToolInfo } from "./tools.js";

type AppDeps = {
  token: string;
  defaultModel: string;
  tools: ToolService<ChatResume>;
  llm: LlmClient;
  maxIterations?: number;
  // Secretos configurados que nunca deben viajar al navegador.
  secrets?: string[];
  boards?: BoardStore;
};

const callBody = z.object({ args: z.record(z.unknown()).default({}) });
const decisionBody = z.object({ decision: z.enum(["approve", "deny"]), argsHash: z.string().optional() });
// El cliente SOLO puede mandar user/assistant: system y tool los arma el servidor.
const chatBody = z.object({
  model: z.string().min(1).max(100).optional(),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(20_000) }))
    .min(1)
    .max(100),
});

/** Lee el cuerpo como UTF-8 sin pasar de `max` bytes; devuelve null (y cancela el stream) si se excede. */
async function readTextLimited(body: ReadableStream<Uint8Array> | null, max: number): Promise<string | null> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel().catch(() => undefined); return null; }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));   // igual que Request.text(): UTF-8 sin BOM
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  const errorMessage = (err: unknown) => redactSecrets(err instanceof Error ? err.message : String(err), deps.secrets);
  // Respuestas JSON que pueden llevar texto del upstream (ToolResult): se redactan antes de salir.
  const jsonRedacted = (c: Context, body: unknown) =>
    c.body(redactSecrets(JSON.stringify(body), deps.secrets), 200, { "content-type": "application/json" });
  const writeEvent = (ev: ChatEvent) => redactSecrets(JSON.stringify(ev), deps.secrets);
  const chatDeps: ChatDeps = { llm: deps.llm, tools: deps.tools, maxIterations: deps.maxIterations };

  app.get("/api/health", (c) => c.json({ ok: true }));

  app.use("/api/*", async (c, next) => {
    const provided = c.req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
    if (!safeEqual(provided, deps.token)) return c.json({ error: "unauthorized" }, 401);
    await next();
  });

  const firstIssue = (e: z.ZodError) => { const i = e.issues[0]; return i ? `${i.path.join(".") || "(raíz)"}: ${i.message}` : "cuerpo inválido"; };
  const storeError = (c: Context, err: unknown) => {
    console.error("[boards] error de almacenamiento:", err instanceof Error ? err.message : String(err));   // solo al log del servidor
    return c.json({ error: "storage_error", message: "No se pudo guardar el tablero" }, 500);
  };
  const unavailable = (c: Context) => c.json({ error: "boards_unavailable" }, 503);
  async function readJson(c: Context): Promise<{ ok: true; json: unknown } | { ok: false; res: Response }> {
    const tooLarge = { ok: false as const, res: c.json({ error: "payload_too_large" }, 413) };
    // 1) content-length ya excedido → 413 sin leer una sola parte del cuerpo.
    const declared = Number(c.req.header("content-length"));
    if (Number.isFinite(declared) && declared > LIMITS.maxBodyBytes) return tooLarge;
    // 2) el tamaño real se valida igual (content-length ausente o mentiroso): se lee por trozos y se corta al pasar el límite.
    const text = await readTextLimited(c.req.raw.body, LIMITS.maxBodyBytes);
    if (text === null) return tooLarge;
    try { return { ok: true, json: JSON.parse(text) }; }
    catch { return { ok: false, res: c.json({ error: "invalid_body", message: "JSON inválido" }, 400) }; }
  }
  /**
   * Tool de escritura → nombre; desconocida o catálogo caído → se acepta (el widget queda "obsoleto" en el front).
   * Esa regla es defensa en profundidad, no la barrera real: la protección verdadera es la compuerta de
   * `ToolService.call` (el run path no ejecuta nada sin pasar por ella). Por eso el catálogo se consulta
   * UNA sola vez por request; con el MCP caído, una consulta por fuente congelaba el guardado.
   */
  const writeToolIn = async (input: BoardInput): Promise<string | null> => {
    let byName: Map<string, ToolInfo>;
    try { byName = new Map((await deps.tools.getCatalog()).tools.map((t) => [t.name, t])); }
    catch { return null; /* catálogo caído → se acepta */ }
    for (const w of input.widgets) for (const s of w.sources) {
      if (byName.get(s.tool)?.readOnly === false) return s.tool;
    }
    return null;
  };
  app.get("/api/boards", async (c) => {
    if (!deps.boards) return unavailable(c);
    try { return c.json({ boards: await deps.boards.list() }); } catch (err) { return storeError(c, err); }
  });
  app.post("/api/boards", async (c) => {
    if (!deps.boards) return unavailable(c);
    const body = await readJson(c);
    if (!body.ok) return body.res;
    const parsed = boardInputSchema.safeParse(body.json);
    if (!parsed.success) return c.json({ error: "invalid_body", message: firstIssue(parsed.error) }, 400);
    const bad = await writeToolIn(parsed.data);
    if (bad) return c.json({ error: "invalid_body", message: `La tool ${bad} no es de solo lectura` }, 400);
    try { return c.json({ board: await deps.boards.create(parsed.data) }, 201); }
    catch (err) {
      if (err instanceof Error && err.message === "limit:boards") return c.json({ error: "limit_reached", message: "Máximo 100 tableros" }, 409);
      return storeError(c, err);
    }
  });

  app.get("/api/boards/:id", async (c) => {
    if (!deps.boards) return unavailable(c);
    try { const board = await deps.boards.get(c.req.param("id")); return board ? c.json({ board }) : c.json({ error: "board_not_found" }, 404); }
    catch (err) { return storeError(c, err); }
  });
  app.put("/api/boards/:id", async (c) => {
    if (!deps.boards) return unavailable(c);
    const body = await readJson(c);
    if (!body.ok) return body.res;
    if (typeof body.json !== "object" || body.json === null || Array.isArray(body.json)) return c.json({ error: "invalid_body", message: "(raíz): se esperaba un objeto" }, 400);
    const { baseVersion, ...rest } = body.json as Record<string, unknown>;
    if (!Number.isInteger(baseVersion) || (baseVersion as number) < 1) return c.json({ error: "invalid_body", message: "baseVersion: debe ser un entero ≥ 1" }, 400);
    const parsed = boardInputSchema.safeParse(rest);
    if (!parsed.success) return c.json({ error: "invalid_body", message: firstIssue(parsed.error) }, 400);
    const bad = await writeToolIn(parsed.data);
    if (bad) return c.json({ error: "invalid_body", message: `La tool ${bad} no es de solo lectura` }, 400);
    try {
      const r = await deps.boards.update(c.req.param("id"), parsed.data, baseVersion as number);
      if (r.status === "not_found") return c.json({ error: "board_not_found" }, 404);
      if (r.status === "conflict") return c.json({ error: "version_conflict", board: r.board }, 409);
      return c.json({ board: r.board });
    } catch (err) { return storeError(c, err); }
  });
  app.delete("/api/boards/:id", async (c) => {
    if (!deps.boards) return unavailable(c);
    try { return (await deps.boards.remove(c.req.param("id"))) ? c.json({ deleted: true }) : c.json({ error: "board_not_found" }, 404); }
    catch (err) { return storeError(c, err); }
  });

  app.get("/api/tools", async (c) => {
    try {
      return jsonRedacted(c, await deps.tools.getCatalog());
    } catch (err) {
      return c.json({ error: "mcp_unavailable", message: errorMessage(err) }, 502);
    }
  });

  app.post("/api/tools/:name/call", async (c) => {
    const body = callBody.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    try {
      const r = await deps.tools.call(c.req.param("name"), body.data.args);
      if (r.status === "ok") return jsonRedacted(c, { status: "ok", result: r.result });
      if (r.status === "approval_required") return c.json({ status: "approval_required", approval: r.approval }, 202);
      return c.json({ status: "unknown_tool", error: r.error }, 404);
    } catch (err) {
      return c.json({ error: "mcp_unavailable", message: errorMessage(err) }, 502);
    }
  });

  app.post("/api/approvals/:id", async (c) => {
    const body = decisionBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const id = c.req.param("id");
    if (body.data.decision === "deny") {
      return deps.tools.deny(id, "playground")
        ? c.json({ status: "denied" })
        : c.json({ status: "rejected", reason: "not_found" }, 404);
    }
    if (!body.data.argsHash) return c.json({ error: "argsHash_required" }, 400);
    const run = await deps.tools.claimAndRun(id, body.data.argsHash, "playground");
    if (run.status === "rejected") {
      return c.json({ status: "rejected", reason: run.reason }, run.reason === "not_found" ? 404 : 409);
    }
    return jsonRedacted(c, { status: "executed", result: run.result });
  });

  app.get("/api/models", async (c) => {
    try {
      return c.json({ models: await deps.llm.listModels(), default: deps.defaultModel });
    } catch (err) {
      return c.json({ error: "llm_unavailable", message: errorMessage(err) }, 502);
    }
  });

  const sse = (c: Context, events: AsyncGenerator<ChatEvent>) =>
    streamSSE(c, async (stream) => {
      try {
        for await (const ev of events) await stream.writeSSE({ event: ev.type, data: writeEvent(ev) });
      } catch (err) {
        const ev: ChatEvent = { type: "error", message: errorMessage(err) };
        await stream.writeSSE({ event: ev.type, data: writeEvent(ev) });
      }
    });

  app.post("/api/chat", async (c) => {
    const body = chatBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: "invalid_body", message: "Historial demasiado largo o mensaje inválido: recortá la conversación." }, 400);
    }
    const state = newChat(body.data.model ?? deps.defaultModel, body.data.messages);
    return sse(c, runChat({ ...chatDeps, signal: c.req.raw.signal }, state));
  });

  app.post("/api/chat/approvals/:id", async (c) => {
    const body = decisionBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    return sse(c, resumeChat({ ...chatDeps, signal: c.req.raw.signal }, c.req.param("id"), body.data.decision, body.data.argsHash));
  });

  return app;
}
