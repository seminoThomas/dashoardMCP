export type Row = Record<string, unknown>;
export type Shape =
  | { kind: "empty" }
  | { kind: "scalar"; value: unknown }
  | { kind: "kv"; entries: [string, unknown][] }
  | { kind: "table"; columns: string[]; rows: Row[] }
  | { kind: "bars"; label: string; value: string; rows: Row[] };

const LABEL_HINTS = ["label", "name", "nombre", "stage", "etapa", "intent", "intencion", "status", "estado", "motivo", "day", "date", "hour"];
const VALUE_HINTS = ["count", "total", "value", "n", "cantidad"];
const MAX_BAR_ROWS = 30;
const MAX_COLUMNS = 12;

const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);

function shapeOfRows(rows: Row[]): Shape {
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].slice(0, MAX_COLUMNS);
  // Una columna toda null no sirve ni de etiqueta ni de valor; una etiqueta tolera algún valor malformado
  // (n8n a veces manda un objeto donde espera un string) que después se muestra como "Sin clasificar".
  const has = (c: string, type: string) => rows.some((r) => typeof r[c] === type);
  const numeric = columns.filter((c) => has(c, "number") && rows.every((r) => r[c] == null || typeof r[c] === "number"));
  const textual = columns.filter((c) => has(c, "string") && !has(c, "number"));
  if (numeric.length > 0 && textual.length > 0 && rows.length <= MAX_BAR_ROWS) {
    const label = textual.find((c) => LABEL_HINTS.includes(c.toLowerCase())) ?? textual[0];
    const value = numeric.find((c) => VALUE_HINTS.includes(c.toLowerCase())) ?? numeric[0];
    return { kind: "bars", label, value, rows };
  }
  return { kind: "table", columns, rows };
}

/**
 * Decide cómo mostrar una respuesta cuya forma no conocemos de antemano: n8n todavía no
 * tiene contratos cerrados, así que el render genérico es la red de seguridad.
 */
export function detectShape(data: unknown): Shape {
  if (data === null || data === undefined) return { kind: "empty" };
  if (Array.isArray(data)) {
    if (data.length === 0) return { kind: "empty" };
    if (data.every(isRow)) return shapeOfRows(data);
    return { kind: "table", columns: ["value"], rows: data.map((value) => ({ value })) };
  }
  if (isRow(data)) {
    const nested = Object.values(data).find((v) => Array.isArray(v) && v.length > 0 && v.every(isRow)) as Row[] | undefined;
    if (nested) return shapeOfRows(nested);
    return { kind: "kv", entries: Object.entries(data) };
  }
  return { kind: "scalar", value: data };
}
