import type { Row } from "./aggregate";
import type { Column, RowSet } from "./rowSets";
import { humanizeKey } from "./format";
export type { Row } from "./aggregate";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export function getByPath(root: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, k) => (isObj(acc) ? acc[k] : undefined), root);
}
export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") { const n = Number(v.trim()); return Number.isFinite(n) ? n : null; }
  return null;
}
const cell = (v: unknown, col: Column): unknown => {
  if (v === undefined || v === null) return null;
  if (col.numericString) return toNumber(v);
  return typeof v === "object" ? null : v;
};
export function flattenRows(result: { data?: unknown }, rs: RowSet): Row[] {
  const node = getByPath(result, rs.path);
  const cols = rs.columns.filter((c) => c.role !== null);          // R-42: columnas sin rol no entran a las filas
  const pick = (obj: unknown): Row => Object.fromEntries(cols.map((c) => [c.path, cell(getByPath(obj, c.path), c)]));
  if (rs.kind === "array") return Array.isArray(node) ? node.filter(isObj).map(pick) : [];
  if (rs.kind === "record") return isObj(node) ? [pick(node)] : [];
  if (!isObj(node) || !rs.keyColumn) return [];
  const valueCol = cols[0];
  return Object.entries(node).map(([k, v]) => ({
    [rs.keyColumn!.name]: k,
    ...(isObj(v) ? pick(v) : valueCol ? { [valueCol.path]: cell(v, valueCol) } : {}),
  }));
}
/** Record de 1 fila → una fila por medida pedida (para barras "una por medida"). La llave es `metrica`, la medida `valor`. */
export function unpivotRows(row: Row, columns: Column[], paths: string[]): Row[] {
  return paths.map((p) => {
    const col = columns.find((c) => c.path === p);
    return { metrica: col?.label ?? humanizeKey(p), valor: toNumber(row[p]), unidad: col?.unit ?? null };
  });
}
