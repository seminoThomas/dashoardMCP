import OpenAI from "openai";
import type { ChatMessage, ToolCall } from "./chatTypes.js";
import type { ToolInfo } from "./tools.js";

export type LlmToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type LlmEvent = { type: "text"; delta: string } | { type: "tool_call"; call: ToolCall };

export interface LlmClient {
  streamTurn(input: {
    model: string;
    messages: ChatMessage[];
    tools: LlmToolDef[];
    signal?: AbortSignal;
  }): AsyncIterable<LlmEvent>;
  listModels(): Promise<string[]>;
}

export function toToolDef(t: ToolInfo): LlmToolDef {
  const { $schema: _omit, ...parameters } = t.inputSchema as Record<string, unknown>;
  return {
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: Object.keys(parameters).length > 0 ? parameters : { type: "object", properties: {} },
    },
  };
}

export function toOpenAiMessages(messages: ChatMessage[]): OpenAI.Chat.ChatCompletionMessageParam[] {
  return messages.map((m) => {
    if (m.role === "assistant") {
      return {
        role: "assistant" as const,
        content: m.content,
        ...(m.tool_calls?.length
          ? {
              tool_calls: m.tool_calls.map((c) => ({
                id: c.id,
                type: "function" as const,
                function: { name: c.name, arguments: c.arguments },
              })),
            }
          : {}),
      };
    }
    if (m.role === "tool") return { role: "tool" as const, tool_call_id: m.tool_call_id, content: m.content };
    return { role: m.role, content: m.content };
  });
}

type ToolCallDelta = { index: number; id?: string; function?: { name?: string; arguments?: string } };

/** Junta los deltas de `tool_calls` de un stream (llegan fragmentados por índice). */
export function createToolCallAccumulator() {
  const slots = new Map<number, { id: string; name: string; arguments: string }>();
  return {
    push(delta: ToolCallDelta): void {
      const slot = slots.get(delta.index) ?? { id: "", name: "", arguments: "" };
      if (delta.id) slot.id = delta.id;
      // El nombre llega entero; algunos proveedores lo repiten en cada chunk, así que no se concatena.
      if (delta.function?.name && !slot.name) slot.name = delta.function.name;
      if (delta.function?.arguments) slot.arguments += delta.function.arguments;
      slots.set(delta.index, slot);
    },
    flush(): ToolCall[] {
      return [...slots.entries()]
        .sort(([a], [b]) => a - b)
        .map(([i, s]) => ({ id: s.id || `call_${i}`, name: s.name, arguments: s.arguments }))
        .filter((c) => c.name);
    },
  };
}

const NON_CHAT = /embed|rerank|tts|speech|transcri|whisper|image|search/i;

export function isChatModel(id: string): boolean {
  return !NON_CHAT.test(id);
}

export const DEFAULT_TIMEOUT_MS = 120_000;

/**
 * Opciones del cliente OpenAI. El timeout cubre la espera de los headers de la respuesta
 * (el stream en sí no se corta una vez iniciado). maxRetries en 1 evita reintentos
 * silenciosos largos que dejarían el chat colgado.
 */
export function buildClientOptions(opts: { apiKey: string; baseUrl: string; timeoutMs?: number }) {
  return {
    apiKey: opts.apiKey,
    baseURL: opts.baseUrl,
    timeout: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxRetries: 1,
  };
}

export const DEFAULT_MAX_TOKENS = 4096;

/** Request de chat.completions: siempre con tope de max_tokens para acotar una generación descontrolada. */
export function buildChatParams(input: { model: string; messages: ChatMessage[]; tools: LlmToolDef[]; maxTokens?: number }) {
  return {
    model: input.model,
    messages: toOpenAiMessages(input.messages),
    max_tokens: input.maxTokens ?? DEFAULT_MAX_TOKENS,
    stream: true as const,
    ...(input.tools.length > 0 ? { tools: input.tools, tool_choice: "auto" as const } : {}),
  };
}

export function createHelmcodeClient(opts: { apiKey: string; baseUrl: string; timeoutMs?: number; maxTokens?: number }): LlmClient {
  const client = new OpenAI(buildClientOptions(opts));
  return {
    async *streamTurn({ model, messages, tools, signal }) {
      const stream = await client.chat.completions.create(buildChatParams({ model, messages, tools, maxTokens: opts.maxTokens }), { signal });
      const acc = createToolCallAccumulator();
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta;
        if (delta?.content) yield { type: "text" as const, delta: delta.content };
        for (const tc of delta?.tool_calls ?? []) acc.push(tc);
      }
      for (const call of acc.flush()) yield { type: "tool_call" as const, call };
    },

    async listModels() {
      const list = await client.models.list();
      return list.data.map((m) => m.id).filter(isChatModel).sort();
    },
  };
}
