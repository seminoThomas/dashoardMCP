import type { Board, BoardInput, BoardSummary } from "./boardTypes";
import type { ChatEvent, ToolResult } from "./types";
import { createSseParser } from "./sse";

const TOKEN_KEY = "anepsa-dashboard-token";

// sessionStorage es solo una comodidad por pestaña: si no está disponible, se vuelve a pedir el token.
export function getToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setToken(token: string): void {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* sin storage: no pasa nada */
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: unknown,
  ) {
    super(typeof body === "object" && body && "message" in body ? String((body as { message: unknown }).message) : `HTTP ${status}`);
  }
}

function headers(json: boolean): Record<string, string> {
  return { authorization: `Bearer ${getToken()}`, ...(json ? { "content-type": "application/json" } : {}) };
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? "GET",
    headers: headers(init.body !== undefined),
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

/** POST que responde con SSE: llama a `onEvent` por cada evento del chat a medida que llega. */
export async function streamSse(path: string, body: unknown, onEvent: (e: ChatEvent) => void, signal?: AbortSignal): Promise<void> {
  const res = await fetch(path, { method: "POST", headers: headers(true), body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) throw new ApiError(res.status, await res.json().catch(() => ({})));
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const ev of parser.feed(decoder.decode(value, { stream: true }))) onEvent(JSON.parse(ev.data) as ChatEvent);
  }
}

export const boardsApi = {
  list: () => api<{ boards: BoardSummary[] }>("/api/boards"),
  get: (id: string) => api<{ board: Board }>(`/api/boards/${encodeURIComponent(id)}`),
  create: (input: BoardInput) => api<{ board: Board }>("/api/boards", { method: "POST", body: input }),
  update: (id: string, input: BoardInput, baseVersion: number) =>
    api<{ board: Board }>(`/api/boards/${encodeURIComponent(id)}`, { method: "PUT", body: { ...input, baseVersion } }),
  remove: (id: string) => api<{ deleted: true }>(`/api/boards/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
type CallResponse = { status: "ok"; result: ToolResult } | { status: string };
export const STALE_CATALOG_ERROR = "El MCP no respondió y no se pudo confirmar que la tool sea de lectura. Reintentá en unos minutos.";
export async function callToolForWidget(tool: string, args: Record<string, unknown>, opts: { catalogStale?: boolean } = {}): Promise<ToolResult> {
  try {
    const res = await api<CallResponse>(`/api/tools/${encodeURIComponent(tool)}/call`, { method: "POST", body: { args } });
    if (res.status === "ok") return (res as { result: ToolResult }).result;
    if (res.status === "approval_required" && opts.catalogStale) return { ok: false, error: STALE_CATALOG_ERROR };   // el servidor falla cerrado con el catálogo viejo
    if (res.status === "approval_required") return { ok: false, error: "La tool requiere aprobación: no se puede usar en un widget" };
    return { ok: false, error: "La tool no devolvió un resultado de lectura" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
