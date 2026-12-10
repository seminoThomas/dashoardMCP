import { contractState } from "./rowSets";
import type { ResultState } from "./partial";
import type { ToolInfo } from "./types";
import { domainLabel, toolLabel } from "./toolLabels";
export type Grouped = { available: { domain: string; label: string; tools: ToolInfo[] }[]; unavailable: { tool: ToolInfo; message: string }[] };
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export function groupTools(tools: ToolInfo[], query = ""): Grouped {
  const q = norm(query.trim());
  // Busca por etiqueta amigable, dominio (crudo y amigable), nombre técnico y descripción; sin distinguir acentos.
  const match = (t: ToolInfo) => !q || [toolLabel(t), t.domain, domainLabel(t.domain), t.name, t.description].some((s) => norm(s).includes(q));
  const byDomain = new Map<string, ToolInfo[]>();
  const unavailable: Grouped["unavailable"] = [];
  for (const t of [...tools].sort((a, b) => a.name.localeCompare(b.name)).filter(match)) {
    const st = contractState(t);
    if (st.buildable) byDomain.set(t.domain, [...(byDomain.get(t.domain) ?? []), t]);
    else unavailable.push({ tool: t, message: st.message });
  }
  return { available: [...byDomain].map(([domain, ts]) => ({ domain, label: domainLabel(domain), tools: ts })), unavailable };
}
export function sourceChip(state: ResultState | "obsolete"): string | null {
  return ({ ok: null, failed: "falló", stub: "todavía no implementada", empty: "sin filas", not_found: "sin filas", data_error: "devolvió un error", obsolete: "obsoleta" } as const)[state];
}
