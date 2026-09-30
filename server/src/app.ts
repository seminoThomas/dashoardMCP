import { timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { newChat, resumeChat, runChat, type ChatDeps, type ChatEvent, type ChatResume } from "./chatLoop.js";
import type { LlmClient } from "./helmcode.js";
import { redactSecrets } from "./redact.js";
import type { ToolService } from "./toolService.js";

type AppDeps = {
  token: string;
  defaultModel: string;
  tools: ToolService<ChatResume>;
  llm: LlmClient;
  maxIterations?: number;
  // Secretos configurados que nunca deben viajar al navegador.
  secrets?: string[];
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
