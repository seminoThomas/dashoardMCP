import type { AggName } from "./aggregate";
import { humanizeKey } from "./format";

export type Role = "time" | "dimension" | "measure";
export type Unit = "count" | "pct" | "mxn" | "ms" | "s" | "h" | "score";
export type Grain = "hour" | "day" | "week";
export type Column = {
  path: string;               // relativo al row set, con puntos: "respuesta_por_mensaje.p50_s"
  name: string;               // último segmento
  label: string;              // humanizeKey(name) (de format.ts)
  role: Role | null;          // null = columna sin rol (texto libre): no se ofrece en el editor
  unit?: Unit; grain?: Grain; tz?: "utc" | "cdmx";
  agg?: "sum" | "avg" | "min" | "max" | "count";   // x-agg-default
  additive: boolean;          // false si x-additive === false
  numericString: boolean; pii: boolean;
};
export type RowSet = {
  id: string; label: string;
  path: string;               // "data", "data.items", "data.por_dia"
  kind: "array" | "map" | "record";
  keyColumn?: Column;         // solo kind "map": { path: name, role de x-key, grain, tz }
  columns: Column[];          // en el orden de las properties del schema
};
export type PartialFlag = { path: string; when: true | false | "non-null" };  // path relativo a data; "[]" marca arrays

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const xOnly = (n: Json): Json => Object.fromEntries(Object.entries(n).filter(([k]) => k.startsWith("x-")));
const typeOf = (n: Json): string | undefined => (Array.isArray(n.type) ? (n.type as string[]).find((t) => t !== "null") : (n.type as string | undefined));
const ROLES = new Set(["time", "dimension", "measure"]);
const UNITS_SET = new Set(["count", "pct", "mxn", "ms", "s", "h", "score"]);
const AGGS = new Set(["sum", "avg", "min", "max", "count"]);
const GRAINS = new Set(["hour", "day", "week"]);

/** Desenvuelve anyOf con null (hasta 6 niveles) fusionando los x-* de cada envoltorio. Acepta la meta en la propiedad O en una rama. */
export function unwrap(node: unknown): Json | null {
  if (!isObj(node)) return null;
  let n: Json = node;
  for (let i = 0; i < 6 && Array.isArray(n.anyOf); i++) {
    const branch = (n.anyOf as unknown[]).find((b) => isObj(b) && b.type !== "null");
    if (!isObj(branch)) break;
    const { anyOf: _drop, ...rest } = n;
    n = { ...branch, ...xOnly(rest) };
  }
  return n;
}
function column(path: string, x: Json): Column {
  const name = path.split(".").pop() as string;
  const grain = x["x-grain"], tz = x["x-tz"], unit = x["x-unit"], agg = x["x-agg-default"];
  return {
    path, name, label: humanizeKey(name),
    role: ROLES.has(x["x-role"] as string) ? (x["x-role"] as Role) : null,
    ...(UNITS_SET.has(unit as string) ? { unit: unit as Unit } : {}),
    ...(GRAINS.has(grain as string) ? { grain: grain as Grain } : {}),
    ...(tz === "utc" || tz === "cdmx" ? { tz } : {}),
    ...(AGGS.has(agg as string) ? { agg: agg as Column["agg"] } : {}),
    additive: x["x-additive"] !== false,
    numericString: x["x-numeric-string"] === true,
    pii: x["x-pii"] === true,
  };
}
/** Columnas escalares de un objeto. `nested`: aplana objetos anidados con path punteado (arrays y mapas NO son columnas). */
function collectColumns(n: Json, nested: boolean, prefix = ""): Column[] {
  const cols: Column[] = [];
  for (const [k, raw] of Object.entries(isObj(n.properties) ? n.properties : {})) {
    const c = unwrap(raw);
    if (!c || c["x-rows"] || c["x-flag"]) continue;
    const t = typeOf(c);
    if (t === "array") continue;
    if (t === "object" || isObj(c.properties)) { if (nested && isObj(c.properties)) cols.push(...collectColumns(c, nested, `${prefix}${k}.`)); continue; }
    cols.push(column(`${prefix}${k}`, c));
  }
  return cols;
}

function buildRowSet(node: Json, rows: Json, path: string[]): RowSet | null {
  const id = rows.id as string;
  const label = typeof rows.label === "string" ? rows.label : humanizeKey(id);
  const p = path.join(".");
  if (typeOf(node) === "array") {
    const item = unwrap(node.items);
    return item ? { id, label, path: p, kind: "array", columns: collectColumns(item, true) } : null;
  }
  if (isObj(node.additionalProperties) && isObj(node["x-key"])) {
    const key = node["x-key"] as Json;
    const keyName = typeof key.name === "string" ? key.name : "clave";
    const keyColumn = column(keyName, { "x-role": key["x-role"] ?? "dimension", "x-grain": key["x-grain"], "x-tz": key["x-tz"] });
    const value = unwrap(node.additionalProperties);
    const objValue = !!value && (typeOf(value) === "object" || isObj(value.properties));
    const valueName = typeof node["x-value-name"] === "string" ? (node["x-value-name"] as string) : "valor";
    const columns = !value ? [] : objValue ? collectColumns(value, true) : [column(valueName, value)];
    return { id, label, path: p, kind: "map", keyColumn, columns };
  }
  if (typeOf(node) === "object" && isObj(node.properties)) return { id, label, path: p, kind: "record", columns: collectColumns(node, false) };
  return null;
}
function visit(node: Json, path: string[], depth: number, out: RowSet[], ids: Set<string>): void {
  if (depth > 6) return;
  const rows = node["x-rows"];
  if (isObj(rows) && typeof rows.id === "string") {
    const rs = buildRowSet(node, rows, path);
    if (rs) {
      if (ids.has(rs.id)) throw new Error(`row set duplicado: ${rs.id}`);
      ids.add(rs.id);
      out.push(rs);
      if (rs.kind !== "record") return;            // no se desciende dentro de array/map; sí dentro de un record
    }
  }
  for (const [k, raw] of Object.entries(isObj(node.properties) ? node.properties : {})) {
    const c = unwrap(raw);
    if (c) visit(c, [...path, k], depth + 1, out, ids);
  }
}
export function extractRowSets(schema: Json | undefined): RowSet[] {
  const root = unwrap(schema);
  if (!root || root["x-shape"] === "opaque") return [];
  const data = unwrap(isObj(root.properties) ? root.properties.data : undefined);
  if (!data) return [];
  const out: RowSet[] = [];
  visit(data, ["data"], 0, out, new Set());
  return out;
}
