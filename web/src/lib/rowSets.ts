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
