import type { ToolResult } from "./types";
import type { PartialFlag } from "./rowSets";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function valuesAt(node: unknown, segs: string[]): unknown[] {
  if (segs.length === 0) return [node];
  const [seg, ...rest] = segs;
  const isArr = seg.endsWith("[]");
  const child = isObj(node) ? node[isArr ? seg.slice(0, -2) : seg] : undefined;
  if (!isArr) return valuesAt(child, rest);
  return Array.isArray(child) ? child.flatMap((el) => valuesAt(el, rest)) : [];
}
export function detectPartial(data: unknown, flags: PartialFlag[]): boolean {
  return flags.some((f) => valuesAt(data, f.path.split(".")).some((v) => (f.when === "non-null" ? v !== null && v !== undefined && v !== "" : v === f.when)));
}
export function detectPartialByName(data: unknown): boolean {
  if (!isObj(data)) return false;
  return (isObj(data.muestra) && data.muestra.parcial === true) || data.muestra_parcial === true || data.truncado === true ||
    data.pagina_completa === false || (typeof data.next_cursor === "string" && data.next_cursor !== "");
}
export type ResultState = "ok" | "failed" | "stub" | "data_error" | "not_found" | "empty";
export function classifyResult(result: ToolResult): { state: ResultState; message?: string } {
  if (!result.ok) return { state: "failed", message: result.error ?? "Error desconocido" };
  const d = result.data;
  if (isObj(d) && typeof d.mensaje === "string" && typeof d.motivo_bloqueo === "string") return { state: "stub" };
  if (isObj(d) && typeof d.error === "string" && d.error !== "") return { state: "data_error", message: d.error };
  if (isObj(d) && d.found === false) return { state: "not_found" };
  if (d === undefined || d === null || (isObj(d) && Object.keys(d).length === 0)) return { state: "empty" };
  return { state: "ok" };
}
