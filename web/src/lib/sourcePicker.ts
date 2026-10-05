import { contractState } from "./rowSets";
import type { ResultState } from "./partial";
import type { ToolInfo } from "./types";
export type Grouped = { available: { domain: string; tools: ToolInfo[] }[]; unavailable: { tool: ToolInfo; message: string }[] };
export function groupTools(tools: ToolInfo[], query = ""): Grouped {
  const q = query.trim().toLowerCase();
  const match = (t: ToolInfo) => !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
  const byDomain = new Map<string, ToolInfo[]>();
  const unavailable: Grouped["unavailable"] = [];
  for (const t of [...tools].sort((a, b) => a.name.localeCompare(b.name)).filter(match)) {
    const st = contractState(t);
    if (st.buildable) byDomain.set(t.domain, [...(byDomain.get(t.domain) ?? []), t]);
    else unavailable.push({ tool: t, message: st.message });
  }
  return { available: [...byDomain].map(([domain, ts]) => ({ domain, tools: ts })), unavailable };
}
export function sourceChip(state: ResultState | "obsolete"): string | null {
  return ({ ok: null, failed: "falló", stub: "todavía no implementada", empty: "sin filas", not_found: "sin filas", data_error: "devolvió un error", obsolete: "obsoleta" } as const)[state];
}
