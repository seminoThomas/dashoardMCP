export type ToolInfo = {
  name: string;
  domain: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  readOnly: boolean;
  async: boolean;
  /** Nombre amigable declarado por el MCP (tool.title o annotations.title), si lo hay. */
  title?: string;
};

export type ToolResult = {
  ok: boolean;
  data?: unknown;
  error?: string;
  trace_id?: string;
  took_ms?: number;
  job_id?: string;
};

type McpTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: unknown;
  annotations?: { readOnlyHint?: boolean; title?: string };
};

const ASYNC_MARKER = "Operación asíncrona";

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function toToolInfo(tool: McpTool): ToolInfo {
  const description = tool.description ?? "";
  const title = (tool.title ?? tool.annotations?.title)?.trim();
  return {
    name: tool.name,
    ...(title ? { title } : {}),
    domain: tool.name.includes("__") ? tool.name.split("__")[0] : "otros",
    description,
    inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
    ...(isPlainObject(tool.outputSchema) ? { outputSchema: tool.outputSchema } : {}),
    // Sin annotations (o readOnlyHint distinto de true) la tool cuenta como escritura.
    readOnly: tool.annotations?.readOnlyHint === true,
    async: description.includes(ASYNC_MARKER),
  };
}

type McpCallResult = { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean };

const isEnvelope = (v: unknown): v is ToolResult => isPlainObject(v) && typeof (v as { ok?: unknown }).ok === "boolean";

/** Convierte la respuesta de `tools/call` (structuredContent o texto JSON con el envelope de n8n) en un ToolResult. */
export function parseToolResult(res: McpCallResult): ToolResult {
  if (isEnvelope(res.structuredContent)) {
    return res.isError ? { ...res.structuredContent, ok: false } : res.structuredContent;
  }
  const text = res.content?.find((c) => c.type === "text")?.text;
  if (text === undefined) return { ok: false, error: "Respuesta vacía del MCP" };
  try {
    const body = JSON.parse(text) as ToolResult;
    return res.isError ? { ...body, ok: false } : body;
  } catch {
    return { ok: false, error: text };
  }
}
