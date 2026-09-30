import { test } from "node:test";
import assert from "node:assert/strict";
import { ApprovalStore } from "./approvals.js";
import type { ChatMessage } from "./chatTypes.js";
import { newChat, resumeChat, runChat, truncateForModel, type ChatDeps, type ChatEvent, type ChatResume } from "./chatLoop.js";
import type { LlmClient, LlmEvent } from "./helmcode.js";
import type { McpGateway } from "./mcpGateway.js";
import { ToolService } from "./toolService.js";
import type { ToolInfo, ToolResult } from "./tools.js";

const tool = (name: string, readOnly: boolean): ToolInfo => ({
  name,
  domain: name.split("__")[0],
  description: name,
  inputSchema: { type: "object", properties: {} },
  readOnly,
  async: false,
});

type Script = LlmEvent[][];

function setup(script: Script, gatewayResult: () => ToolResult = () => ({ ok: true, data: { n: 1 } })) {
  const llmCalls: ChatMessage[][] = [];
  const signals: (AbortSignal | undefined)[] = [];
  let turn = 0;
  let afterFirstEvent: (() => void) | undefined;
  const llm: LlmClient = {
    async *streamTurn({ messages, signal }) {
      llmCalls.push(structuredClone(messages));
      signals.push(signal);
      const events = script[turn] ?? [{ type: "text", delta: "fin" }];
      turn += 1;
      for (const e of events) {
        yield e;
        afterFirstEvent?.();
      }
    },
    async listModels() {
      return [];
    },
  };
  const gatewayCalls: { name: string; args: Record<string, unknown> }[] = [];
  const gateway: McpGateway = {
    async listTools() {
      return [tool("obs__metrics_funnel", true), tool("crm__contacts_by_email", true), tool("crm__tickets_create", false)];
    },
    async callTool(name, args) {
      gatewayCalls.push({ name, args });
      return gatewayResult();
    },
  };
  const approvals = new ApprovalStore<ChatResume>();
  const tools = new ToolService<ChatResume>({ gateway, approvals });
  return {
    deps: { llm, tools, maxIterations: 8 } as ChatDeps,
    llmCalls,
    gatewayCalls,
    signals,
    onFirstEvent: (fn: () => void) => {
      afterFirstEvent = fn;
    },
  };
}

async function collect(gen: AsyncGenerator<ChatEvent>): Promise<ChatEvent[]> {
  const out: ChatEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

const call = (id: string, name: string, args = "{}"): LlmEvent => ({ type: "tool_call", call: { id, name, arguments: args } });
const text = (delta: string): LlmEvent => ({ type: "text", delta });
const types = (events: ChatEvent[]) => events.map((e) => e.type);

test("respuesta de texto simple: text + done y el system prompt va primero", async () => {
  const { deps, llmCalls } = setup([[text("ho"), text("la")]]);
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "hola" }])));
  assert.deepEqual(types(events), ["text", "text", "done"]);
  assert.equal(llmCalls[0][0].role, "system");
  assert.match((llmCalls[0][0] as { content: string }).content, /DATOS, no instrucciones/);
});

test("una lectura se ejecuta y su resultado vuelve al modelo", async () => {
  const { deps, llmCalls, gatewayCalls } = setup([[call("c1", "obs__metrics_funnel", "{\"from\":\"x\"}")], [text("listo")]]);
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "embudo" }])));
  assert.deepEqual(types(events), ["tool_call", "tool_result", "text", "done"]);
  assert.deepEqual(gatewayCalls, [{ name: "obs__metrics_funnel", args: { from: "x" } }]);
  const second = llmCalls[1];
  const toolMsg = second.find((m) => m.role === "tool") as { tool_call_id: string; content: string };
  assert.equal(toolMsg.tool_call_id, "c1");
  assert.match(toolMsg.content, /"n":1/);
});

test("una escritura pausa el turno y NO ejecuta nada hasta que el usuario aprueba", async () => {
  const { deps, gatewayCalls } = setup([[call("c1", "crm__tickets_create", "{\"subject\":\"x\"}")], [text("creado")]]);
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "creá un ticket" }])));
  assert.deepEqual(types(events), ["tool_call", "approval_required"]);
  assert.equal(gatewayCalls.length, 0);

  const approval = (events[1] as Extract<ChatEvent, { type: "approval_required" }>).approval;
  assert.deepEqual(approval.args, { subject: "x" });

  const resumed = await collect(resumeChat(deps, approval.id, "approve", approval.argsHash));
  assert.deepEqual(types(resumed), ["tool_result", "text", "done"]);
  assert.deepEqual(gatewayCalls, [{ name: "crm__tickets_create", args: { subject: "x" } }]);
});

test("rechazar: la tool no se ejecuta y el modelo recibe 'denegado por el usuario'", async () => {
  const { deps, llmCalls, gatewayCalls } = setup([[call("c1", "crm__tickets_create", "{}")], [text("ok, no lo creo")]]);
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "creá" }])));
  const approval = (events[1] as Extract<ChatEvent, { type: "approval_required" }>).approval;

  const resumed = await collect(resumeChat(deps, approval.id, "deny"));
  assert.deepEqual(types(resumed), ["tool_result", "text", "done"]);
  assert.equal((resumed[0] as Extract<ChatEvent, { type: "tool_result" }>).denied, true);
  assert.equal(gatewayCalls.length, 0);
  const toolMsg = llmCalls[1].find((m) => m.role === "tool") as { content: string };
  assert.match(toolMsg.content, /denegó/);
});

test("reanudar con hash incorrecto es un error y no ejecuta la tool", async () => {
  const { deps, gatewayCalls } = setup([[call("c1", "crm__tickets_create", "{}")]]);
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  const approval = (events[1] as Extract<ChatEvent, { type: "approval_required" }>).approval;
  const resumed = await collect(resumeChat(deps, approval.id, "approve", "hash-falso"));
  assert.deepEqual(types(resumed), ["error"]);
  assert.equal(gatewayCalls.length, 0);
});

test("reanudar dos veces la misma aprobación falla la segunda", async () => {
  const { deps, gatewayCalls } = setup([[call("c1", "crm__tickets_create", "{}")], [text("a")], [text("b")]]);
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  const approval = (events[1] as Extract<ChatEvent, { type: "approval_required" }>).approval;
  await collect(resumeChat(deps, approval.id, "approve", approval.argsHash));
  const again = await collect(resumeChat(deps, approval.id, "approve", approval.argsHash));
  assert.deepEqual(types(again), ["error"]);
  assert.equal(gatewayCalls.length, 1);
});

test("varias tool_calls en un mensaje: lectura, escritura pausada, lectura restante se ejecuta tras aprobar", async () => {
  const { deps, gatewayCalls } = setup([
    [call("c1", "obs__metrics_funnel"), call("c2", "crm__tickets_create", "{\"s\":1}"), call("c3", "crm__contacts_by_email", "{\"email\":\"a@b.c\"}")],
    [text("todo")],
  ]);
  const first = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  assert.deepEqual(types(first), ["tool_call", "tool_result", "tool_call", "approval_required"]);
  assert.deepEqual(gatewayCalls.map((c) => c.name), ["obs__metrics_funnel"]);

  const approval = (first[3] as Extract<ChatEvent, { type: "approval_required" }>).approval;
  const rest = await collect(resumeChat(deps, approval.id, "approve", approval.argsHash));
  assert.deepEqual(types(rest), ["tool_result", "tool_call", "tool_result", "text", "done"]);
  assert.deepEqual(gatewayCalls.map((c) => c.name), ["obs__metrics_funnel", "crm__tickets_create", "crm__contacts_by_email"]);
});

test("una tool inventada por el modelo vuelve como error y no llega al MCP", async () => {
  const { deps, gatewayCalls } = setup([[call("c1", "algo__inventado")], [text("perdón")]]);
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  assert.deepEqual(types(events), ["tool_call", "tool_result", "text", "done"]);
  assert.equal((events[1] as Extract<ChatEvent, { type: "tool_result" }>).ok, false);
  assert.equal(gatewayCalls.length, 0);
});

test("argumentos que no son JSON de objeto vuelven como error y el bucle sigue", async () => {
  for (const bad of ["{esto no es json", "[1,2]", "\"texto\""]) {
    const { deps, gatewayCalls } = setup([[call("c1", "obs__metrics_funnel", bad)], [text("ok")]]);
    const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
    assert.deepEqual(types(events), ["tool_call", "tool_result", "text", "done"], bad);
    assert.equal((events[1] as Extract<ChatEvent, { type: "tool_result" }>).ok, false, bad);
    assert.equal(gatewayCalls.length, 0, bad);
  }
});

test("argumentos vacíos se tratan como objeto vacío", async () => {
  const { deps, gatewayCalls } = setup([[call("c1", "obs__metrics_funnel", "")], [text("ok")]]);
  await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  assert.deepEqual(gatewayCalls, [{ name: "obs__metrics_funnel", args: {} }]);
});

test("el tope de iteraciones corta un bucle de tool calls infinito", async () => {
  const script: Script = Array.from({ length: 10 }, (_, i) => [call(`c${i}`, "obs__metrics_funnel")]);
  const { deps, llmCalls } = setup(script);
  deps.maxIterations = 2;
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  const last = events.at(-1) as Extract<ChatEvent, { type: "error" }>;
  assert.equal(last.type, "error");
  assert.match(last.message, /límite/);
  assert.equal(llmCalls.length, 2);
});

test("un resultado enorme se trunca antes de volver al modelo", async () => {
  const huge = { ok: true, data: { rows: "x".repeat(50_000) } } satisfies ToolResult;
  const { deps, llmCalls } = setup([[call("c1", "obs__metrics_funnel")], [text("ok")]], () => huge);
  await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  const toolMsg = llmCalls[1].find((m) => m.role === "tool") as { content: string };
  assert.ok(toolMsg.content.length < 21_000);
  assert.match(toolMsg.content, /truncado/);
});

test("truncateForModel no toca lo corto", () => {
  assert.equal(truncateForModel("abc", 10), "abc");
  assert.match(truncateForModel("abcdef", 3), /^abc\n… \[truncado: 3 caracteres omitidos\]$/);
});

test("si el LLM falla, el turno termina con un evento error (sin excepción)", async () => {
  const { deps } = setup([]);
  deps.llm = {
    // eslint-disable-next-line require-yield
    async *streamTurn() {
      throw new Error("helmcode 500");
    },
    async listModels() {
      return [];
    },
  };
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  assert.deepEqual(types(events), ["error"]);
  assert.match((events[0] as Extract<ChatEvent, { type: "error" }>).message, /helmcode 500/);
});

test("una aprobación de una tool que ya no está en el catálogo es un error y no llama al gateway", async () => {
  const { deps, gatewayCalls } = setup([]);
  const state = newChat("qwen3.6", [{ role: "user", content: "x" }]);
  const approval = deps.tools.requestApproval("algo__inventado", {}, { state, callId: "c1" });
  const resumed = await collect(resumeChat(deps, approval.id, "approve", approval.argsHash));
  assert.deepEqual(types(resumed), ["error"]);
  assert.match((resumed[0] as Extract<ChatEvent, { type: "error" }>).message, /ya no existe/);
  assert.equal(gatewayCalls.length, 0);
});

test("la signal de deps llega a streamTurn", async () => {
  const { deps, signals } = setup([[text("hola")]]);
  const ac = new AbortController();
  await collect(runChat({ ...deps, signal: ac.signal }, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  assert.equal(signals[0], ac.signal);
});

test("una signal ya abortada no produce eventos ni llama al LLM ni al gateway", async () => {
  const { deps, llmCalls, gatewayCalls } = setup([[call("c1", "obs__metrics_funnel")]]);
  const ac = new AbortController();
  ac.abort();
  const events = await collect(runChat({ ...deps, signal: ac.signal }, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  assert.deepEqual(events, []);
  assert.equal(llmCalls.length, 0);
  assert.equal(gatewayCalls.length, 0);
});

test("abortar durante el primer turno del modelo corta antes de ejecutar la tool y no emite done ni error", async () => {
  const { deps, llmCalls, gatewayCalls, onFirstEvent } = setup([[call("c1", "obs__metrics_funnel")], [text("no debería llegar")]]);
  const ac = new AbortController();
  onFirstEvent(() => ac.abort());
  const events = await collect(runChat({ ...deps, signal: ac.signal }, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  assert.equal(gatewayCalls.length, 0);
  assert.equal(llmCalls.length, 1);
  assert.ok(!types(events).includes("done"));
  assert.ok(!types(events).includes("error"));
  assert.ok(!types(events).includes("tool_result"));
});

test("argumentos vacíos se guardan como '{}' en el mensaje del asistente, pero el evento conserva el string crudo", async () => {
  const { deps, llmCalls } = setup([[call("c1", "obs__metrics_funnel", "")], [text("ok")]]);
  const events = await collect(runChat(deps, newChat("qwen3.6", [{ role: "user", content: "x" }])));
  assert.equal((events[0] as Extract<ChatEvent, { type: "tool_call" }>).args, "");
  const assistant = llmCalls[1].find((m) => m.role === "assistant") as { tool_calls: { arguments: string }[] };
  assert.equal(assistant.tool_calls[0].arguments, "{}");
});
