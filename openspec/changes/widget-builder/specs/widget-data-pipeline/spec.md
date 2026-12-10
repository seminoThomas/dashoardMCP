# widget-data-pipeline — Especificación (capability NUEVA, Dashboard web, funciones PURAS)

## Propósito

Pipeline puro, sin React ni red, que transforma `outputSchema` + resultados de N tools en un modelo de gráfico: **extraer row sets → aplanar → bucketizar tiempo → agregar → full outer join N-ario → modelo de gráfico**, con avisos tipados. Todo vive en `web/src/lib/` y se testea con `node:test` + `node:assert/strict` (`tsx --test`), con **test rojo primero** (Strict TDD).

Repo: `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`. Lote: L3 (depende de las FORMAS de L1, no de su código). Imports en `web/src` SIN extensión. Los tests viven al lado: `web/src/lib/<modulo>.test.ts`. Sin `Date` para clasificar zonas horarias: el bucketing usa el reloj local del string.

## Módulos (todos nuevos salvo indicación)

| Archivo | Exporta |
|---|---|
| `boardTypes.ts` | tipos de tablero (reexport de `server/src/boardSchema`, solo `export type`) |
| `rowSets.ts` | `extractRowSets`, `extractPartialFlags`, `readRequiresOneOf`, `contractState`, `allowedAggs`, `Column`, `RowSet`, `PartialFlag` |
| `flatten.ts` | `getByPath`, `flattenRows`, `Row`, `toNumber` |
| `timeBuckets.ts` | `bucketTime`, `grainRank`, `isFinerThan`, `formatBucket`, `Grain` |
| `aggregate.ts` | `aggregateValues`, `aggregateRows`, `resolveAgg` |
| `join.ts` | `outerJoin`, `NO_DATA_KEY`, `JoinedTable`, `Warning`, `WarningCode` |
| `partial.ts` | `detectPartial`, `detectPartialByName`, `classifyResult` |
| `chartModel.ts` | `buildChartModel`, `seriesKey`, `uniqueSeriesKey`, `ChartModel` |
| `validateWidget.ts` | `validateWidget`, `ValidationIssue` |
| `runWidget.ts` | `runWidget` (orquestador puro con `callTool` inyectado) — agregado respecto de la propuesta, ver Riesgos |
| `concurrency.ts` | `mapWithLimit`, `createLimiter` |
| `format.ts` (modificar) | `formatByUnit` |
| `widgets.ts` (modificar) | `roundedRange` (ver spec `tool-catalog` TCT-06) |
| `dateRange.ts` (nuevo, agregado después) | `resolveRange`, `absoluteToRange`, `validateRange`, `todayCdmx`, … (ver WBU-13) |
| `sourceArgs.ts` (nuevo, agregado después) | `pruneEmptyArgs`, `setSourceArg` (args tipados de las fuentes; ver WDP-09 y WBU-07) |
| `widgetViews.ts` (modificar) | agregar `SLA_BREACHED: "Vencido"` a `ENUMS` |

Tipos comunes (en `rowSets.ts`):

```ts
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
```

---

## Requirements

### Requirement: WDP-01 `extractRowSets(outputSchema)`

`extractRowSets(schema: Record<string, unknown> | undefined): RowSet[]` MUST recorrer el JSON Schema del envelope empezando en `properties.data` (desenvolviendo `anyOf` con `{type:"null"}`; tolerando la meta en la propiedad O en una rama del `anyOf`). Un nodo con `x-rows` es un row set; su `path` = `"data"` + `.<prop>` por cada propiedad atravesada. Reglas:
- **array** (`type:"array"` + `items`): `kind:"array"`; columnas = propiedades de `items` aplanadas recursivamente con path punteado (objetos anidados se aplanan; arrays y mapas dentro de la fila se ignoran, no son columnas).
- **map** (`additionalProperties` objeto + `x-key`): `kind:"map"`; `keyColumn = { path: x-key.name, name: x-key.name, role: x-key["x-role"], grain, tz }`; si el valor es objeto → columnas por sus propiedades; si es escalar → UNA columna `{ path: x-value-name ?? "valor", ...anotaciones del valor }`.
- **record** (`type:"object"` con `properties` y `x-rows`): `kind:"record"`; columnas = propiedades **escalares** (las demás se ignoran como columnas pero se desciende a ellas para buscar row sets anidados).
- No se desciende dentro de un row set de tipo array o map buscando otros (sí dentro de un record). Profundidad máxima 6.
- `Column.role` = `x-role` o `null`; `additive = x-additive !== false`; `pii = x-pii === true`; `numericString = x-numeric-string === true`.
- Schema `undefined`, sin `data`, o con `x-shape:"opaque"` → `[]`.
- IDs duplicados dentro de la misma tool → lanza `Error("row set duplicado: <id>")`.

#### Scenario: array `items`
- GIVEN un schema con `data.properties.items = { type:"array", "x-rows":{id:"items",label:"Sesiones"}, items:{ type:"object", properties:{ etapa:{"x-role":"dimension"}, ultimo_evento_en:{"x-role":"time"}, telefono:{"x-role":"dimension","x-pii":true} } } }`
- WHEN `extractRowSets(schema)`
- THEN devuelve 1 row set `{ id:"items", path:"data.items", kind:"array" }` con 3 columnas, y `telefono.pii === true`

#### Scenario: mapa con clave de tiempo
- GIVEN `data.properties.por_dia` con `x-rows`, `x-key:{name:"dia","x-role":"time","x-grain":"day","x-tz":"cdmx"}` y `additionalProperties.properties.tasa_pct = {"x-role":"measure","x-unit":"pct","x-additive":false,"x-agg-default":"avg"}`
- WHEN se extrae
- THEN `kind:"map"`, `keyColumn.role === "time"`, `keyColumn.grain === "day"`, columnas `[tasa_pct]` con `additive:false`, `unit:"pct"`, `agg:"avg"`

#### Scenario: mapa de escalares
- GIVEN `motivos_de_derivacion` con `x-key:{name:"motivo","x-role":"dimension"}` y `additionalProperties:{"x-role":"measure","x-unit":"count"}`
- WHEN se extrae
- THEN columnas = `[{ path:"valor", name:"valor", role:"measure", unit:"count" }]`

#### Scenario: anidado `respuesta_por_mensaje[].respuesta_por_mensaje.p50_s`
- GIVEN un array cuyo item tiene el objeto anidado `respuesta_por_mensaje` con `p50_s` measure `s`
- WHEN se extrae
- THEN existe la columna con `path:"respuesta_por_mensaje.p50_s"` y `name:"p50_s"`

#### Scenario: array dentro de la fila se ignora
- GIVEN el item de `por_agente` con `ultimas: {type:"array"}` sin `x-rows`
- WHEN se extrae
- THEN `ultimas` NO aparece como columna ni como row set

#### Scenario: `anyOf` con null
- GIVEN `data` como `{ anyOf:[{type:"object",properties:{…}}, {type:"null"}] }` y `x-rows` dentro de la rama objeto
- WHEN se extrae
- THEN encuentra el row set igual

#### Scenario: record con mapas anidados (handoff_rate)
- GIVEN `data` = record con id `resumen` y propiedades escalares + `por_dia` (mapa con `x-rows`)
- WHEN se extrae
- THEN devuelve dos row sets: `resumen` (path `data`, kind record, solo columnas escalares) y `por_dia` (path `data.por_dia`)

#### Scenario: opaco / ausente
- GIVEN `{ "x-shape":"opaque", type:"object" }` y también `undefined`
- WHEN se extrae
- THEN `[]` en ambos

#### Scenario: id duplicado
- GIVEN dos nodos con `x-rows.id === "items"`
- WHEN se extrae
- THEN lanza `Error("row set duplicado: items")`

---

### Requirement: WDP-02 Estado de contrato y utilidades del schema

```ts
export function contractState(info: { readOnly: boolean; outputSchema?: Record<string, unknown> }):
  | { buildable: true }
  | { buildable: false; reason: "write" | "no_contract" | "opaque" | "no_rowsets"; message: string };
export function extractPartialFlags(schema): PartialFlag[];     // recorre data; "[]" para arrays
export function readRequiresOneOf(schema): string[][];          // raíz "x-requires-one-of" o []
export function allowedAggs(col: Column): AggName[];
```

`contractState`: `!readOnly` → `write` / `"No es de solo lectura"`; sin `outputSchema` → `no_contract` / `"Esta tool aún no declara contrato"`; `x-shape:"opaque"` → `opaque` / `"Sin contrato de datos todavía"`; sin row sets → `no_rowsets` / `"No expone filas para graficar"`; si no → `{buildable:true}`.
`allowedAggs`: columna `measure` aditiva → `["sum","avg","min","max","count"]`; `measure` no aditiva → `["avg","min","max","count"]` (NO `sum`); `dimension`/`time` → `["count","count_distinct"]`; `role:null` → `[]`.
`extractPartialFlags`: por cada hoja con `x-flag:"partial"` → `{ path: "muestra.parcial", when: x-partial-when ?? true }`; dentro de arrays el path lleva `[]` (`"respuesta_por_mensaje[].muestra.parcial"`).

#### Scenario: escritura
- GIVEN `{ readOnly:false, outputSchema:{...} }`
- WHEN `contractState`
- THEN `{buildable:false, reason:"write", message:"No es de solo lectura"}`

#### Scenario: MCP viejo
- GIVEN `{ readOnly:true }`
- WHEN `contractState`
- THEN `reason:"no_contract"`, `message:"Esta tool aún no declara contrato"`

#### Scenario: no aditiva no ofrece sum
- GIVEN una columna `{role:"measure", additive:false}`
- WHEN `allowedAggs(col)`
- THEN `["avg","min","max","count"]`

#### Scenario: flags con polaridad
- GIVEN `pagina_completa` con `x-partial-when:false` y `next_cursor` con `"non-null"` y `muestra.parcial` sin `when`
- WHEN `extractPartialFlags`
- THEN `[{path:"pagina_completa",when:false},{path:"next_cursor",when:"non-null"},{path:"muestra.parcial",when:true}]`

#### Scenario: requires-one-of
- GIVEN raíz con `"x-requires-one-of":[["session_id","phone"]]`
- WHEN `readRequiresOneOf`
- THEN `[["session_id","phone"]]`; sin la clave → `[]`

---

### Requirement: WDP-03 `flattenRows(result, rowSet)` y `getByPath`

```ts
export type Row = Record<string, unknown>;
export function getByPath(root: unknown, path: string): unknown;               // "data.por_dia" sobre el ToolResult; undefined si falta
export function toNumber(v: unknown): number | null;                            // number finito → v; string numérico (trim, "," NO) → Number; resto → null
export function flattenRows(result: { data?: unknown }, rowSet: RowSet): Row[];
```

Reglas: el nodo = `getByPath(result, rowSet.path)`; `null`/`undefined`/tipo equivocado → `[]` (nunca lanza). **array**: cada elemento objeto → fila plana con claves punteadas (`{"respuesta_por_mensaje.p50_s": 1.2, ...}`); elementos no-objeto se saltan. **map**: por cada entrada `[k, v]` → fila `{ [keyColumn.name]: k, ...flat(v) }` si `v` es objeto, o `{ [keyColumn.name]: k, valor: v }` (o `x-value-name`) si es escalar; el ORDEN de entradas es el de la respuesta (no se ordena acá). **record**: UNA fila con las columnas escalares. `null` MUST preservarse (nunca se convierte a 0). Para columnas con `numericString:true` el valor se convierte con `toNumber`; no convertibles → `null`. Los arrays y objetos anidados no declarados como columna se omiten.

**Despivotado** (`SourceSpec.unpivot === true`, solo `kind:"record"`): `unpivotRows(row: Row, columns: Column[], paths: string[]): Row[]` MUST devolver una fila por path pedido: `{ metrica: <label de la columna>, valor: toNumber(row[path]), unidad: col.unit ?? null }`; la columna llave es `metrica` (dimension) y la medida es `valor`.

#### Scenario: mapa `por_dia` desordenado
- GIVEN `result.data.por_dia = { "2026-10-01":{sesiones:20,tasa_pct:15}, "2026-09-29":{sesiones:18,tasa_pct:11.1} }` y un row set map con `keyColumn.name:"dia"`
- WHEN `flattenRows`
- THEN `[{dia:"2026-10-01",sesiones:20,tasa_pct:15},{dia:"2026-09-29",sesiones:18,tasa_pct:11.1}]` (mismo orden de entrada)

#### Scenario: array anidado
- GIVEN `por_agente:[{agente:"A",duracion:{p50_s:2.5,p90_s:4}}]`
- WHEN se aplana con el row set de `por_agente`
- THEN `[{agente:"A","duracion.p50_s":2.5,"duracion.p90_s":4}]`

#### Scenario: null preservado
- GIVEN `items:[{intencion:null,periodo:null,count:3}]`
- WHEN se aplana
- THEN la fila conserva `intencion:null` y `periodo:null`

#### Scenario: mapa de escalares
- GIVEN `motivos_de_derivacion:{DECISION_DEL_BOT:18}`
- WHEN se aplana (row set con `keyColumn.name:"motivo"`)
- THEN `[{motivo:"DECISION_DEL_BOT",valor:18}]`

#### Scenario: monto string
- GIVEN `items:[{amount:"1234.50"},{amount:"abc"},{amount:null}]` y columna `numericString:true`
- WHEN se aplana
- THEN `amount` = `1234.5`, `null`, `null`

#### Scenario: nodo faltante / vacío / equivocado
- GIVEN `result = {data:{}}`, `{data:null}`, `{}` y `{data:{items:"x"}}`
- WHEN `flattenRows` con row set `data.items`
- THEN `[]` en los cuatro casos, sin lanzar

#### Scenario: record del funnel
- GIVEN `data:{sesiones_totales:100,leads_identificados:40,tasa_lead_a_registro_pct:50,nota:"x"}` y record con esas columnas
- WHEN `flattenRows`
- THEN una fila con las columnas escalares con rol (la `nota` sin rol se omite)

#### Scenario: despivotado
- GIVEN la fila del funnel y `paths:["sesiones_totales","leads_identificados"]`
- WHEN `unpivotRows`
- THEN `[{metrica:"Sesiones totales",valor:100,unidad:"count"},{metrica:"Leads identificados",valor:40,unidad:"count"}]`

---

### Requirement: WDP-04 `bucketTime(value, grain)` — reloj local del string

```ts
export type Grain = "hour" | "day" | "week";
export function bucketTime(value: unknown, grain: Grain): string | null;
export function grainRank(g: Grain): number;                    // hour=0, day=1, week=2
export function isFinerThan(requested: Grain, source: Grain | undefined): boolean;  // requested < source en rank; source undefined → false
export function formatBucket(bucket: string, grain: Grain): string;
```

`bucketTime` MUST parsear con regex `^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}))?` sobre un `string` (ignorando el offset, **incluido el sufijo `Z`**, `+00:00` y cualquier otro: **reloj local del string, sin `Date` zonal ni `Intl`**; R-35). Un valor `"2026-10-01T03:15:00Z"` cae en el bucket `2026-10-01` (se lee `03` como hora local, NO se convierte a CDMX). Esto es una decisión vigente de la spec; el diseño original proponía convertir la `Z` con `Intl` (CODE-REVIEW MED-03, **no confirmado**: depende de si algún campo de tiempo sin `x-tz` sale del MCP con `Z`; pendiente de contrastar contra producción). El aviso `utc_bucket_shift` cubre solo el caso inverso (fuente `x-tz:"utc"` con fechas en offset local). Salidas: `hour` → `"YYYY-MM-DDTHH"` (si el string no trae hora → `null`); `day` → `"YYYY-MM-DD"`; `week` → el LUNES de esa semana como `"YYYY-MM-DD"` (cálculo de calendario con `Date.UTC` solo para aritmética de días, sin zona). No-string, vacío, mes/día inválido (`2026-13-40`) → `null`. `formatBucket`: `hour` → `"02/10 14:00"`, `day` → `"02/10"`, `week` → `"Sem 28/09"` para el lunes `2026-09-28` (formato `dd/MM`).

#### Scenario: ISO con offset CDMX
- GIVEN `"2026-10-01T23:30:00-06:00"`
- WHEN `bucketTime(v,"day")` y `bucketTime(v,"hour")`
- THEN `"2026-10-01"` y `"2026-10-01T23"` (no se convierte a UTC)

#### Scenario: semana empieza lunes
- GIVEN `"2026-10-04"` (domingo) y `"2026-10-05"` (lunes)
- WHEN `bucketTime(v,"week")`
- THEN `"2026-09-28"` y `"2026-10-05"`

#### Scenario: el offset `Z` también se ignora
- GIVEN `"2026-10-01T03:15:00Z"`
- WHEN `bucketTime(v,"day")` y `bucketTime(v,"hour")`
- THEN `"2026-10-01"` y `"2026-10-01T03"` (no se convierte a CDMX)

#### Scenario: fecha sola con grano hora
- GIVEN `"2026-10-01"` y grano `hour`
- WHEN `bucketTime`
- THEN `null`

#### Scenario: inválidos
- GIVEN `null`, `undefined`, `""`, `1790000000000`, `"2026-13-40"`
- WHEN `bucketTime(v,"day")`
- THEN `null` en todos

#### Scenario: más fino que la fuente
- GIVEN `isFinerThan("hour","day")`, `isFinerThan("day","day")`, `isFinerThan("week","day")`, `isFinerThan("hour",undefined)`
- WHEN se evalúan
- THEN `true`, `false`, `false`, `false`

#### Scenario: etiquetas
- GIVEN `formatBucket("2026-10-02T14","hour")`, `formatBucket("2026-10-02","day")`, `formatBucket("2026-09-28","week")`
- WHEN se formatean
- THEN `"02/10 14:00"`, `"02/10"`, `"Sem 28/09"`

---

### Requirement: WDP-05 Agregación (`aggregate.ts`) — nulos ignorados, tasas no se suman

```ts
export type AggName = "sum" | "avg" | "count" | "min" | "max" | "count_distinct";
export function aggregateValues(values: unknown[], agg: AggName): number | null;
export function resolveAgg(col: Column | undefined, requested: AggName): { agg: AggName; warning?: "non_additive_agg" };
export function aggregateRows(
  rows: Row[],
  keyOf: (row: Row) => string | null,
  measures: { path: string; agg: AggName }[],
): { keys: string[]; values: Map<string, Record<string, number | null>>; dropped: number; multi: Record<string, boolean> };
```

`aggregateValues`: `sum/avg/min/max` consideran solo números finitos (strings/null/undefined/NaN ignorados); si no queda ninguno → `null` (**nunca 0**); `avg` = suma/cantidad; **`count` = cantidad de NÚMEROS FINITOS** (`0` si no hay ninguno; así `[10,null,20,"x",undefined]` da `2`: los strings no cuentan; R-49/Q-08, que resuelve la contradicción que tenía el texto anterior "valores no nulos"); `count_distinct` = cardinalidad de `String(v)` de los valores presentes (ni `null`, ni `undefined`, ni `""`). `aggregateRows` aplica `aggregateValues` salvo en `count`: `count` de una columna cuenta los valores **presentes** (no nulos y no vacíos, sean números o texto), para que `count` sobre una columna de texto sirva; `path:"*"` con `agg:"count"` cuenta FILAS del grupo (con otro `agg` da `null`). `resolveAgg`: si `col.additive === false` y `requested === "sum"` → `{agg:"avg", warning:"non_additive_agg"}`. `aggregateRows`: filas con `keyOf(row) === null` se descartan y suman a `dropped`; `keys` en orden de primera aparición; `multi[path] = true` si algún grupo agregó más de 1 fila para esa medida.

#### Scenario: nulos ignorados
- GIVEN `[10, null, 20, "x", undefined]`
- WHEN `aggregateValues(v,"sum")` / `"avg"` / `"count"`
- THEN `30`, `15`, `2`

#### Scenario: todo nulo → null, no 0
- GIVEN `[null, undefined]`
- WHEN `sum`, `avg`, `min`, `max`
- THEN `null` en las cuatro; `count` → `0`

#### Scenario: count_distinct
- GIVEN `["a","b","a",null]`
- WHEN `count_distinct`
- THEN `2`

#### Scenario: `pct` nunca se suma
- GIVEN `resolveAgg({role:"measure",unit:"pct",additive:false}, "sum")`
- WHEN se resuelve
- THEN `{agg:"avg", warning:"non_additive_agg"}`

#### Scenario: agrupar y descartar sin llave
- GIVEN filas `[{d:"x",n:1},{d:"x",n:2},{d:null,n:9}]`, `keyOf = r => r.d`, medida `{path:"n",agg:"sum"}`
- WHEN `aggregateRows`
- THEN `keys:["x"]`, `values.get("x") = {n:3}`, `dropped:1`, `multi.n:true`

#### Scenario: `count` de una columna de texto en `aggregateRows`
- GIVEN 3 filas con llave `"a"` y la columna `modo` con valores `["x", null, "y"]`, medida `{path:"modo",agg:"count"}`
- WHEN `aggregateRows`
- THEN `values.get("a").modo === 2` (cuenta los presentes; `aggregateValues(["x",null,"y"],"count")` daría `0` porque no son números)

#### Scenario: contar filas con `*`
- GIVEN 3 filas con llave `"a"` y medida `{path:"*",agg:"count"}`
- WHEN se agrega
- THEN `values.get("a")["*"] === 3`

---

### Requirement: WDP-06 Full outer join N-ario por llave (`join.ts`)

```ts
export const NO_DATA_KEY = "(sin dato)";
export type WarningCode =
  | "source_no_dimension" | "partial_sample" | "no_overlap" | "tz_mismatch" | "utc_bucket_shift"
  | "mixed_units" | "non_additive_agg" | "approx_agg" | "finer_than_source" | "dropped_no_key"
  | "source_failed" | "source_stub" | "source_empty" | "truncated_keys" | "others_grouped"
  | "pie_first_series_only" | "bucket_span_too_large" | "pii_dimension";
export type Warning = { code: WarningCode; severity: "info" | "warn"; message: string; source?: string; detail?: Record<string, unknown> };
export type SeriesMeta = { key: string; alias: string; path: string; label: string; unit?: Unit; additive: boolean; approx?: boolean };
export type JoinInput = {
  alias: string;
  hasKey: boolean;                                // false si la fuente no tiene la dimensión pedida
  keys: string[];                                 // llaves ya normalizadas, en orden
  values: Map<string, Record<string, number | null>>;  // llave -> { [measurePath]: valor }
  series: SeriesMeta[];                           // una por medida (key = seriesKey(alias,path))
  tz?: "utc" | "cdmx";
  partial: boolean;
};
export type JoinedRow = { key: string; values: Record<string, number | null> };  // values por SeriesMeta.key
export type JoinedTable = {
  keyKind: "time" | "dimension"; keyLabel: string; grain?: Grain;
  rows: JoinedRow[]; series: SeriesMeta[]; warnings: Warning[];
};
export function outerJoin(inputs: JoinInput[], opts: { keyKind: "time" | "dimension"; keyLabel: string; grain?: Grain; fillGaps?: boolean; maxGapBuckets?: number }): JoinedTable;
```

Reglas:
1. **Unión de llaves** de todas las fuentes con `hasKey`. Cada fila trae TODAS las series; donde una fuente no tiene la llave → `null` (**nunca 0**).
2. **Orden** (R-32): `time` → ascendente lexicográfico de la llave (cronológico para un mismo grano). `dimension` → por el valor (el total del grupo, ya agregado) descendente de la PRIMERA serie con datos (filas con valor `null` en esa serie al final), desempate por llave con `localeCompare("es")` (también entre filas con `null`, o con valores iguales: el orden nunca depende del orden de entrada). Las claves de las series (`SeriesMeta.key`) MUST ser únicas en todo el widget: quien arma los `JoinInput` (WDP-09) las genera con `uniqueSeriesKey` (WDP-08).
3. **`fillGaps`** (default `true`, solo `keyKind:"time"`, grano `hour`/`day`/`week`): se insertan filas con todo `null` para los buckets intermedios entre la primera y la última llave; si el rango supera `maxGapBuckets` (default 400) NO se rellena y se emite `bucket_span_too_large` (info): `"El rango tiene demasiados intervalos: se omitió el relleno de huecos"`.
4. Llaves de dimensión `null/undefined/""` se normalizan con `NO_DATA_KEY` en la etapa que arma el `JoinInput` (ver WDP-09); `outerJoin` solo las recibe normalizadas.
5. **Avisos**, con estos textos exactos (Spanish):
   - `source_no_dimension` (warn, por fuente con `hasKey:false`): `La fuente ${alias} no tiene la dimensión "${keyLabel}": no aporta datos al cruce.`
   - `partial_sample` (warn, por fuente con `partial:true`): `La fuente ${alias} devolvió una muestra parcial: los números pueden estar incompletos.`
   - `no_overlap` (warn): si hay ≥2 fuentes con `hasKey` y llaves, y la **intersección de TODAS ellas** (no de a pares) es vacía: `Las fuentes no tienen ${keyKind==="time" ? "ningún intervalo" : "ninguna categoría"} en común.`
   - `tz_mismatch` (warn): `keyKind:"time"` y los `tz` de las fuentes con `hasKey` (default `"cdmx"` si `undefined`) difieren: `Las fuentes usan husos distintos (UTC y CDMX): los días pueden estar desfasados hasta 6 h.`
   - `mixed_units` (info): las series (con `unit`) tienen 2 unidades distintas: `Las series usan unidades distintas (${u1} y ${u2}): se dibujan en ejes separados.`; con ≥3 unidades distintas severidad `warn` y texto `Hay más de dos unidades distintas (${lista}): solo se dibujan dos ejes.`
   - `approx_agg` (info, una por serie `additive:false` que agregó >1 fila por bucket — la marca llega en `JoinInput.series[].approx?: boolean`, campo opcional): `La serie "${label}" es un promedio simple de tasas/percentiles: es aproximada.`
   Orden de avisos en el resultado: por severidad (`warn` antes que `info`), luego por orden de aparición.

#### Scenario: join de 3 fuentes con huecos (día)
- GIVEN A con llaves `2026-10-01, 2026-10-02`, B con `2026-10-02, 2026-10-03`, C con `2026-10-03` (grano day, `fillGaps` true)
- WHEN `outerJoin`
- THEN filas con llaves `["2026-10-01","2026-10-02","2026-10-03"]`; en `2026-10-01` las series de B y C son `null`; en `2026-10-03` las de A son `null`; ningún valor es `0` donde faltaba el dato

#### Scenario: relleno de buckets intermedios
- GIVEN una fuente con llaves `2026-10-01` y `2026-10-04`
- WHEN `outerJoin` con `fillGaps` por defecto
- THEN hay 4 filas (`10-01`…`10-04`); `10-02` y `10-03` tienen todas las series en `null`

#### Scenario: rango enorme no rellena
- GIVEN llaves `2020-01-01` y `2026-10-01` (grano day, ~2465 buckets > 400)
- WHEN `outerJoin`
- THEN solo 2 filas y aviso `bucket_span_too_large`

#### Scenario: orden de dimensiones por total desc
- GIVEN una serie con valores `{SERVICIO:70, FAQ:30, CIERRE:90}`
- WHEN `outerJoin` con `keyKind:"dimension"`
- THEN llaves en orden `["CIERRE","SERVICIO","FAQ"]`

#### Scenario: fuente sin la dimensión
- GIVEN B con `hasKey:false` y A con llaves
- WHEN `outerJoin`
- THEN B contribuye series con todo `null` y hay un aviso `source_no_dimension` con `source:"b"` y el texto exacto de arriba

#### Scenario: sin coincidencias
- GIVEN A con llaves `["x"]` y B con `["y"]`
- WHEN `outerJoin` con `keyKind:"dimension"`
- THEN aviso `no_overlap` con texto `"Las fuentes no tienen ninguna categoría en común."`; la tabla tiene 2 filas (full outer)

#### Scenario: huso distinto
- GIVEN A `tz:"cdmx"` y B `tz:"utc"`, ambas con llaves de día
- WHEN `outerJoin` con `keyKind:"time"`
- THEN aviso `tz_mismatch` (warn)

#### Scenario: una fuente parcial
- GIVEN B `partial:true`
- WHEN `outerJoin`
- THEN aviso `partial_sample` con `source:"b"`

#### Scenario: unidades distintas
- GIVEN series con `unit:"pct"` y `unit:"count"`
- WHEN `outerJoin`
- THEN aviso `mixed_units` (info) `"Las series usan unidades distintas (pct y count): se dibujan en ejes separados."`

#### Scenario: `no_overlap` exige intersección vacía de todas
- GIVEN A con `["x","y"]`, B con `["y","z"]` y C con `["z"]` (ningún valor común a las tres, aunque A∩B y B∩C no sean vacías)
- WHEN `outerJoin` con `keyKind:"dimension"`
- THEN hay aviso `no_overlap`; y con C = `["y"]` NO lo hay

#### Scenario: una sola fuente / ninguna
- GIVEN `inputs=[]`
- WHEN `outerJoin`
- THEN `rows: []`, `series: []` y sin lanzar

---

### Requirement: WDP-07 Parcialidad y clasificación de resultados (`partial.ts`)

```ts
export function detectPartial(data: unknown, flags: PartialFlag[]): boolean;
export function detectPartialByName(data: unknown): boolean;   // fallback para tools sin x-flag
export type ResultState = "ok" | "failed" | "stub" | "data_error" | "not_found" | "empty";
export function classifyResult(result: ToolResult): { state: ResultState; message?: string };
```

`detectPartial`: evalúa cada flag sobre `data`; `"[]"` recorre arrays (cualquier elemento que cumpla → `true`); `when:true` ⇒ valor `=== true`; `when:false` ⇒ valor `=== false`; `when:"non-null"` ⇒ valor `!= null` (y `!== ""`). `flags` vacío → `false`. `detectPartialByName` (solo si el schema no trae ningún `x-flag`; SHOULD usarse en ese caso): `data.muestra?.parcial === true`, `data.muestra_parcial === true`, `data.truncado === true`, `data.pagina_completa === false`, `typeof data.next_cursor === "string" && data.next_cursor !== ""`.
`classifyResult` (orden): `!ok` → `failed` con `message = result.error ?? "Error desconocido"`; `data` objeto con `mensaje` string Y `motivo_bloqueo` string → `stub`; `data.error` string no vacío → `data_error` con `message = data.error`; `data.found === false` → `not_found`; `data` ausente/`null`/`{}` → `empty`; si no → `ok`.

#### Scenario: flag simple
- GIVEN `data = { muestra:{parcial:true} }` y flags `[{path:"muestra.parcial",when:true}]`
- WHEN `detectPartial`
- THEN `true`

#### Scenario: polaridad invertida
- GIVEN `data = { pagina_completa:false }` y flags `[{path:"pagina_completa",when:false}]`; y otro caso con `pagina_completa:true`
- WHEN `detectPartial`
- THEN `true` y `false`

#### Scenario: arrays con `[]`
- GIVEN `data = { por_agente:[{muestra:{parcial:false}},{muestra:{parcial:true}}] }` y path `"por_agente[].muestra.parcial"`
- WHEN `detectPartial`
- THEN `true`

#### Scenario: `next_cursor`
- GIVEN `{ next_cursor:"abc" }`, `{ next_cursor:null }` y flags `[{path:"next_cursor",when:"non-null"}]`
- WHEN `detectPartial`
- THEN `true` y `false`

#### Scenario: fallback por nombre
- GIVEN `{ truncado:true }` y flags `[]`
- WHEN `detectPartialByName`
- THEN `true`

#### Scenario: clasificación
- GIVEN (a) `{ok:false,error:"timeout"}`, (b) `{ok:true,data:{mensaje:"TODO",params_recibidos:{},motivo_bloqueo:"x"}}`, (c) `{ok:true,data:{items:[],total:0,error:"HubSpot 401"}}`, (d) `{ok:true,data:{found:false,session_id:"s"}}`, (e) `{ok:true,data:{}}`, (f) `{ok:true,data:{items:[{a:1}]}}`
- WHEN `classifyResult`
- THEN `failed("timeout")`, `stub`, `data_error("HubSpot 401")`, `not_found`, `empty`, `ok`

---

### Requirement: WDP-08 Modelo de gráfico (`chartModel.ts`) y formato por unidad

```ts
export function seriesKey(alias: string, path: string): string;   // `${alias}__${path.replace(/[^A-Za-z0-9_]/g, "_")}`  (sin puntos: Recharts los interpreta como ruta)
export function uniqueSeriesKey(alias: string, path: string, used: Set<string>): string;  // seriesKey + sufijo `__2`, `__3`… si ya está en `used`; registra la clave en `used`
export type SeriesView = { key: string; label: string; unit?: Unit; axis: "left" | "right"; alias: string };
export type ChartModel =
  | { kind: "cartesian"; type: "bar" | "line"; xLabel: string; data: Array<Record<string, string | number | null>>; series: SeriesView[]; axes: { left: { unit?: Unit }; right?: { unit?: Unit } }; warnings: Warning[] }
  | { kind: "pie"; data: Array<{ name: string; value: number }>; unit?: Unit; warnings: Warning[] }
  | { kind: "table"; columns: Array<{ key: string; label: string; unit?: Unit }>; rows: Array<Record<string, string | number | null>>; truncated: boolean; warnings: Warning[] }
  | { kind: "empty"; reason: "no_rows" | "no_series"; warnings: Warning[] };
export function buildChartModel(joined: JoinedTable, chart: ChartType, opts?: { maxPieSlices?: number; maxCategories?: number; maxTableRows?: number }): ChartModel;
```

Reglas:
- `rows.length === 0` → `{kind:"empty",reason:"no_rows"}`; `series.length === 0` → `reason:"no_series"`.
- **cartesian** (`bar`/`line`): cada dato = `{ x: <etiqueta>, [series.key]: valor|null }`; `x` = `formatBucket(key, grain)` para tiempo, o la llave para dimensión. Los `null` se conservan (el render usa `connectNulls={false}`). Eje: la primera unidad distinta (en orden de series) va a `left`, la segunda a `right`, y toda unidad adicional a `right` (con el aviso `mixed_units` de join). Series sin unidad usan el eje de la primera serie. `label` = `measure.label ?? humanizeKey(path)`, prefijado con `${alias} · ` si hay más de una fuente. Dimensión con más de `maxCategories` (default 30) filas → se recorta a las primeras 30 y aviso `truncated_keys` (warn): `Se muestran las primeras 30 de ${n} categorías.`
- **Claves de serie únicas (CODE-REVIEW BAJO-02):** `seriesKey` reemplaza todo carácter fuera de `[A-Za-z0-9_]` por `_`, de modo que `a.b` y `a_b` (o una medida repetida) colisionarían. `runWidget` MUST generar las claves con `uniqueSeriesKey(alias, path, used)` usando UN `Set` compartido por todo el widget: ante colisión agrega el sufijo `__2`, `__3`… al final; la primera ocurrencia conserva `seriesKey` sin sufijo.
- **pie**: usa SOLO la primera serie (si hay >1 → aviso `pie_first_series_only` info: `La torta solo usa la primera serie.`); descarta `null`, `0` y negativos; ordena por valor desc; si quedan más de `maxPieSlices` (default 8): (a) si la serie es **aditiva** (`SeriesMeta.additive`: agregada con `sum`/`count`), las primeras 7 se dejan y el resto se suma en `{name:"Otros", value}` + aviso `others_grouped` (info): `Se agruparon ${k} categorías menores en "Otros".`; (b) si la serie **NO es aditiva** (tasas, promedios, percentiles) NO se suma: se muestran las primeras `maxPieSlices` y se emite `truncated_keys` (warn): `Se muestran las primeras ${maxPieSlices} de ${n} categorías.` (R-37, Q-03); si no quedan porciones → `empty/no_rows`.
- **table**: columnas = llave + cada serie; filas = todas las filas del join (nulls intactos), hasta `maxTableRows` (default 500; si se recorta, `truncated:true`).
- Los `warnings` del `JoinedTable` se propagan primero; los del modelo se agregan después.

`formatByUnit(value: number | null | undefined, unit?: Unit): string` en `web/src/lib/format.ts`: `null`/`undefined`/no finito → `"—"`; `count`/`score`/sin unidad → `formatNumber`; `pct` → `` `${formatNumber(v)}%` ``; `mxn` → `formatMoney(v)`; `ms` → `formatDuration(v)`; `s` → `formatDuration(v * 1000)`; `h` → `formatDuration(v * 3_600_000)`.

#### Scenario: línea con huecos
- GIVEN un join por día con una serie `[10, null, 30]`
- WHEN `buildChartModel(joined, "line")`
- THEN `data[1][series.key] === null` y `kind === "cartesian"`

#### Scenario: dos unidades → eje secundario
- GIVEN series A `unit:"pct"` y B `unit:"count"`
- WHEN `buildChartModel(joined,"line")`
- THEN A `axis:"left"`, B `axis:"right"`, `axes.left.unit === "pct"`, `axes.right?.unit === "count"`

#### Scenario: claves de serie sin puntos
- GIVEN `seriesKey("a","respuesta_por_mensaje.p50_s")`
- WHEN se evalúa
- THEN `"a__respuesta_por_mensaje_p50_s"`

#### Scenario: torta con "Otros"
- GIVEN 12 categorías con valores positivos de una serie aditiva (`additive:true`)
- WHEN `buildChartModel(joined,"pie")`
- THEN 8 porciones, la última `name:"Otros"` con la suma de las 5 menores, y aviso `others_grouped` con `"Se agruparon 5 categorías menores en \"Otros\"."`

#### Scenario: torta con medida no aditiva no suma "Otros"
- GIVEN 12 categorías con valores positivos de una serie `additive:false` (p. ej. `tasa_pct`)
- WHEN `buildChartModel(joined,"pie")`
- THEN 8 porciones (las 8 mayores), ninguna `"Otros"`, y aviso `truncated_keys` con `"Se muestran las primeras 8 de 12 categorías."`

#### Scenario: claves de serie colisionantes
- GIVEN `uniqueSeriesKey("a","x.y",used)` y luego `uniqueSeriesKey("a","x_y",used)` con el mismo `used`
- WHEN se evalúan
- THEN `"a__x_y"` y `"a__x_y__2"`

#### Scenario: torta ignora null/0
- GIVEN valores `[5, null, 0, 3]`
- WHEN pie
- THEN 2 porciones

#### Scenario: tabla recortada
- GIVEN 600 filas
- WHEN `buildChartModel(joined,"table")`
- THEN `rows.length === 500` y `truncated === true`

#### Scenario: vacío
- GIVEN un `JoinedTable` sin filas
- WHEN `buildChartModel`
- THEN `{kind:"empty",reason:"no_rows"}`

#### Scenario: `formatByUnit`
- GIVEN `formatByUnit(15,"pct")`, `formatByUnit(2.5,"s")`, `formatByUnit(null,"mxn")`, `formatByUnit(1500000,"mxn")`
- WHEN se evalúan
- THEN `"15%"`, `"2.5 s"`, `"—"`, `"$1.5 M"` (separador decimal `.` de `es-MX`, vía `Intl.NumberFormat` en `format.ts`)

---

### Requirement: WDP-09 Orquestador `runWidget` (puro, `callTool` inyectado)

```ts
export type RunDeps = {
  catalog: ToolInfo[];
  callTool: (tool: string, args: Record<string, unknown>) => Promise<ToolResult>;  // el front envuelve /api/tools/:name/call
  now?: Date;
};
export type SourceRunState = { alias: string; state: ResultState | "obsolete"; partial: boolean; rows: number; message?: string };
export type WidgetRun = { model: ChartModel; sources: SourceRunState[]; warnings: Warning[]; fetchedAt: number };
export async function runWidget(widget: WidgetInput, deps: RunDeps): Promise<WidgetRun>;   // WidgetInput: el id es opcional (el editor ejecuta borradores)
```

`fetchedAt = (deps.now ?? new Date()).getTime()` (R-50). `WidgetRun.warnings` contiene los avisos de ejecución MÁS los del modelo (`[...ejecución, ...model.warnings]`); la UI MUST mostrarlos todos (WBU-09, `extraRunWarnings`).

Algoritmo:
1. Rango = `resolveRange(widget.range, deps.now)` (`web/src/lib/dateRange.ts`, WBU-13): `relative` → `roundedRange(days, now)`; `absolute` → `absoluteToRange` (00:00 CDMX del día `from` hasta 00:00 CDMX del día siguiente a `to`, exclusivo). Args por fuente = `{ ...buildWidgetArgs(info.inputSchema, rango), ...pruneEmptyArgs(source.args) }` (source.args jamás trae `from`/`to`); `pruneEmptyArgs` (`web/src/lib/sourceArgs.ts`) descarta las claves con `""`, `null` o `undefined` (tableros guardados con strings crudos) para no mandarlas a la tool.
2. Todas las fuentes en paralelo (`Promise.all`; un `callTool` que rechaza → `ToolResult {ok:false,error:<mensaje>}`).
3. Por fuente: si la tool no está en el catálogo o `contractState` no es buildable o el `rowSet` no existe en `extractRowSets` → estado `"obsolete"` (aviso `source_failed`: `La fuente ${alias} quedó obsoleta: la tool o el contrato cambiaron.`), se excluye. Si no: `classifyResult`; `failed`/`data_error` → aviso `source_failed` (`La fuente ${alias} falló: ${message}`, warn); `stub` → `source_stub` (warn, `La fuente ${alias} todavía no está implementada.`); `not_found`/`empty` → `source_empty` (info, `La fuente ${alias} no devolvió filas.`). En estos casos la fuente se excluye del join SIN romper el widget.
4. Fuente usable: `flattenRows` → (si `unpivot`: `unpivotRows`, llave `metrica`, medida `valor`) → resolver columna llave: tiempo → `source.keyPath ?? (rowSet.keyColumn si role time) ?? primera columna role "time"`; dimensión → `source.keyPath ?? columna con name === widget.key.by`. Si no existe → `hasKey:false`. **Grano más grueso (R-36, decisión de Thomas):** si `widget.key.kind==="time"` y la columna llave de una fuente (no `unpivot`) viene en un grano más grueso que el pedido (`isFinerThan(grain, column.grain)`), la fuente **NO se excluye** (`hasKey` sigue en `true`): se emite el aviso `finer_than_source` (warn) por CADA fuente más gruesa que lo pedido, con el texto `La fuente ${alias} ya viene agrupada por ${día|semana}: no se puede abrir por ${hora|día}.`, y se **re-bucketizan TODAS las fuentes** al grano más grueso entre el pedido y el de las columnas llave (`usedGrain`). `JoinedTable.grain` = `usedGrain` y la etiqueta de la llave (`keyLabel`) refleja ese grano (`hora`/`día`/`semana`; en `dimension` = `key.by`). Ninguna fuente queda fuera por esta causa. Llave tiempo = `bucketTime(valor, usedGrain)` (null → fila descartada, cuenta en `dropped`); llave dimensión = `String(valor)` o `NO_DATA_KEY` si null/undefined/"". `resolveAgg` por medida (avisos `non_additive_agg`: `La medida "${label}" es una tasa: se usó promedio en lugar de suma.`). `aggregateRows` → `JoinInput` (`approx` si `multi[path]` y `additive:false`; `partial = detectPartial(data, flags) || (flags vacío && detectPartialByName(data))`). Si `dropped>0` → aviso `dropped_no_key` (info): `Se descartaron ${n} filas de ${alias} sin ${keyLabel}.`. Si una fuente de huso `utc` con strings de offset distinto de `Z`/`+00:00` y grano `day`/`week` → `utc_bucket_shift` (warn): `La fuente ${alias} agrupa en UTC pero sus fechas llegan en hora de CDMX: el día puede estar corrido.`
5. `outerJoin` → `buildChartModel(joined, widget.chart)`. `warnings` = unión de los avisos de ejecución + join + modelo.
6. Si TODAS las fuentes se excluyen → `model.kind === "empty"` con los avisos; nunca lanza.

#### Scenario: una fuente falla y las otras dibujan
- GIVEN dos fuentes: `callTool` de A devuelve `{ok:true,data:{por_dia:{...}}}` y el de B devuelve `{ok:false,error:"timeout"}`
- WHEN `runWidget`
- THEN `model.kind === "cartesian"` con las series de A, `sources[1].state === "failed"` y hay un aviso `source_failed` con `"La fuente b falló: timeout"`

#### Scenario: stub
- GIVEN una fuente cuyo resultado es `{ok:true,data:{mensaje:"TODO",params_recibidos:{},motivo_bloqueo:"x"}}`
- WHEN `runWidget`
- THEN `sources[0].state === "stub"` y aviso `source_stub`

#### Scenario: `callTool` rechaza
- GIVEN `callTool` que lanza `new Error("red caída")`
- WHEN `runWidget`
- THEN no lanza; `sources[0].state === "failed"` y `message === "red caída"`

#### Scenario: cruce de 3 fuentes por día con una parcial y una en UTC
- GIVEN A (`handoff_rate.por_dia`, cdmx, medida `tasa_pct` avg), B (`errors_list.errores`, `keyPath:"inicio"`, `*` count, `muestra.parcial:true`) y C (`handoffs_sentiment_trend.items`, `periodo` utc, `count` sum), `key:{kind:"time",grain:"day"}`
- WHEN `runWidget`
- THEN el modelo tiene 3 series, y los avisos incluyen `partial_sample`(b), `tz_mismatch` y `mixed_units`

#### Scenario: fuente obsoleta
- GIVEN una fuente cuyo `rowSet` ("data.items") ya no existe en el contrato actual
- WHEN `runWidget`
- THEN `state:"obsolete"` y se excluye sin romper

#### Scenario: despivotar funnel
- GIVEN fuente `obs__metrics_funnel`, `rowSet:"data"`, `unpivot:true`, medidas `sesiones_totales`, `leads_identificados`, `key:{kind:"dimension",by:"metrica"}`, chart `bar`
- WHEN `runWidget`
- THEN `model.data` = 2 categorías (`"Sesiones totales"`, `"Leads identificados"`) con una sola serie `valor`

#### Scenario: rango redondeado y args
- GIVEN `now = 2026-10-02T15:04:05Z`, `days:7`, tool con `inputSchema.properties` que declara `from` y `to`, y `source.args = {workflow_id:"abc"}`
- WHEN `runWidget`
- THEN `callTool` recibe `{from:"2026-09-25T16:00:00.000Z",to:"2026-10-02T16:00:00.000Z",workflow_id:"abc"}`

#### Scenario: grano más fino que la fuente
- GIVEN `key:{kind:"time",grain:"hour"}` y una fuente `a` con `keyColumn.grain:"day"`
- WHEN `runWidget`
- THEN aviso `finer_than_source` con `"La fuente a ya viene agrupada por día: no se puede abrir por hora."`, la fuente `a` SÍ aporta series (no queda fuera) y `model.xLabel === "día"`

#### Scenario: se re-bucketizan todas las fuentes al grano más grueso
- GIVEN `key:{kind:"time",grain:"hour"}`, una fuente `a` con llave `por_dia` (grano `day`) y una fuente `b` con fechas ISO con hora
- WHEN `runWidget`
- THEN `b` se agrupa por día (no por hora), el join usa `grain:"day"` y hay exactamente un aviso `finer_than_source` (el de `a`)

#### Scenario: rango personalizado
- GIVEN `range:{kind:"absolute",from:"2026-10-01",to:"2026-10-07"}` y una tool cuyo `inputSchema.properties` declara `from` y `to`
- WHEN `runWidget`
- THEN `callTool` recibe `from:"2026-10-01T06:00:00.000Z"` y `to:"2026-10-08T06:00:00.000Z"`

#### Scenario: args vacíos se podan
- GIVEN `source.args = {workflow_id:"", motivo:null, q:"x"}`
- WHEN `runWidget`
- THEN `callTool` recibe `q:"x"` y NO recibe `workflow_id` ni `motivo`

---

### Requirement: WDP-10 `validateWidget(widget, catalog)`

```ts
export type ValidationIssue = {
  code: "no_sources" | "too_many_sources" | "duplicate_alias" | "tool_not_found" | "tool_not_readonly" | "no_contract" | "opaque_tool"
      | "rowset_missing" | "measure_missing" | "key_missing" | "agg_not_allowed" | "no_measures" | "missing_required_args"
      | "pie_needs_dimension" | "unpivot_needs_record" | "pii_dimension";
  severity: "error" | "warning";
  path: string;     // ej. "sources.1.measures.0"
  message: string;
};
export function validateWidget(widget: WidgetInput, catalog: ToolInfo[]): { ok: boolean; obsolete: boolean; issues: ValidationIssue[] };   // WidgetInput: id opcional
```

`ok` = no hay issues `error`. `obsolete` = hay algún issue de deriva de catálogo: `tool_not_found`, `no_contract`, `opaque_tool`, `rowset_missing`, `measure_missing`, `key_missing` (el widget se marca "obsoleto" y NO se borra). Reglas: 0 fuentes → `no_sources`; >6 → `too_many_sources`; alias repetido → `duplicate_alias`; tool inexistente → `tool_not_found`; `readOnly:false` → `tool_not_readonly`; sin contrato / opaca → `no_contract` / `opaque_tool`; `rowSet` ausente de `extractRowSets` → `rowset_missing`; medida cuyo `path` no es columna (salvo `*` con `count`) → `measure_missing`; `agg` fuera de `allowedAggs` (p.ej. `sum` sobre `pct`) → `agg_not_allowed`; fuente sin medidas → `no_measures`; llave inexistente (`keyPath` o resolución por nombre/rol falla) → `key_missing` (warning si hay otras fuentes que sí la tienen, error si ninguna); args requeridos por `inputSchema.required` o por `x-requires-one-of` sin satisfacer (`source.args` no tiene al menos uno del grupo, ni la tool los recibe por rango) → `missing_required_args` (error, `message: "Falta indicar: session_id o phone"`); `chart:"pie"` con `key.kind === "time"` → warning `pie_needs_dimension` (`"La torta se lee mejor con una dimensión como llave."`, `path:"chart"`; Q-05: la formulación original "key.kind no dimension y sin llave temporal" nunca se cumplía por tipos, así que se avisa cuando la llave es de tiempo); `unpivot:true` sobre row set no `record` → `unpivot_needs_record`; llave dimensión cuya columna es `pii` → warning `pii_dimension` (`La dimensión "${label}" contiene datos personales.`; es **warning, no error**: no bloquea el guardado; R-39). Esta regla es la de la capa pura: el editor de la UI además NO OFRECE columnas `pii` como llave (WBU-07, Q-01), de modo que `pii_dimension` solo se ve en tableros creados por API o editados a mano. No hay gating por args PII (`contractState` es cerrado, R-39; Q-02).

#### Scenario: widget válido
- GIVEN un widget del ejemplo de `board-persistence` BRD-01 y un catálogo con ambos contratos
- WHEN `validateWidget`
- THEN `{ok:true, obsolete:false, issues:[]}`

#### Scenario: `sum` sobre tasa
- GIVEN una medida `tasa_pct` con `agg:"sum"`
- WHEN `validateWidget`
- THEN issue `agg_not_allowed` error en `sources.0.measures.0`

#### Scenario: tool de escritura
- GIVEN una fuente de `handoff__handoffs_create` (`readOnly:false`)
- WHEN `validateWidget`
- THEN issue `tool_not_readonly` y `ok:false`

#### Scenario: deriva de catálogo → obsoleto
- GIVEN una fuente cuya tool ya no está en el catálogo
- WHEN `validateWidget`
- THEN `obsolete:true` con `tool_not_found`

#### Scenario: args "uno u otro"
- GIVEN `intake__intakes_checklist` con `x-requires-one-of:[["session_id","phone"]]` y `source.args = {}`
- WHEN `validateWidget`
- THEN `missing_required_args` con `message:"Falta indicar: session_id o phone"`

#### Scenario: PII como dimensión
- GIVEN `key:{kind:"dimension",by:"telefono"}` y la columna `telefono.pii === true`
- WHEN `validateWidget`
- THEN warning `pii_dimension` (el widget sigue siendo `ok`)

#### Scenario: torta con llave de tiempo
- GIVEN `chart:"pie"` y `key:{kind:"time",grain:"day"}`
- WHEN `validateWidget`
- THEN warning `pie_needs_dimension` con `path:"chart"`; con `key:{kind:"dimension",by:"etapa"}` no aparece

#### Scenario: 7 fuentes
- GIVEN un widget con 7 fuentes
- WHEN `validateWidget`
- THEN `too_many_sources` error

---

### Requirement: WDP-11 Concurrencia acotada

`mapWithLimit<T,R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]>` MUST ejecutar como máximo `limit` tareas simultáneas, preservar el orden del resultado y propagar la primera excepción solo si `fn` lanza (el llamador envuelve para no lanzar). `limit < 1` → se trata como 1. El límite de `mapWithLimit` vale **por llamada**: dos llamadas concurrentes pueden sumar `2 × limit` tareas. Por eso el tope de WBU-08 NO se implementa con `mapWithLimit`.

`createLimiter(limit: number): { run<T>(fn: () => Promise<T>): Promise<T> }` (en `web/src/lib/concurrency.ts`) MUST devolver un **limitador FIFO compartido**: nunca hay más de `limit` tareas en vuelo entre TODOS los que llaman a `run` del mismo limitador, las tareas en espera se atienden en orden de llegada, el cupo liberado pasa directo al siguiente en la cola (sin ventana para colarse), una tarea que rechaza libera su cupo y propaga el error a quien la llamó, y `limit < 1` se trata como 1. Es la pieza que usa `BoardsView` para el tope global de 2 widgets en `loading` (CODE-REVIEW MED-04).

#### Scenario: nunca más de N
- GIVEN 6 tareas que miden concurrencia y `limit = 2`
- WHEN `mapWithLimit`
- THEN el máximo simultáneo observado es 2 y el resultado conserva el orden de entrada

#### Scenario: lista vacía
- GIVEN `[]`
- WHEN se ejecuta
- THEN `[]`

#### Scenario: el limitador es global entre llamadas
- GIVEN `createLimiter(2)` y 6 tareas lanzadas en dos tandas concurrentes de 3 (cada tanda llama `limiter.run` por tarea)
- WHEN se ejecutan, midiendo concurrencia
- THEN el máximo simultáneo observado es 2 (no 4) y las tareas empiezan en orden de llegada

#### Scenario: una tarea que falla libera el cupo
- GIVEN `createLimiter(1)` con una tarea que rechaza y otra en espera
- WHEN la primera rechaza
- THEN la promesa de la primera rechaza con su error y la segunda se ejecuta y resuelve

---

### Requirement: WDP-12 Fix menor: `SLA_BREACHED` en `ENUMS` (L3)

`web/src/lib/widgetViews.ts` MUST agregar `SLA_BREACHED: "Vencido"` a `ENUMS`, de modo que el widget `sessions-active` muestre "Vencido" en vez de "Sla breached". Test en `widgetViews.test.ts`: una sesión con `sla:"SLA_BREACHED"` se renderiza con etiqueta `"Vencido"`.

#### Scenario: etiqueta
- GIVEN una vista `toView("sessions-active", { items:[{session_id:"s",telefono:"x",etapa:"SERVICIO",sla:"SLA_BREACHED",ultimo_evento_en:"2026-10-01T10:00:00-06:00"}], total:1, ventana_horas:24 })`
- WHEN se serializa la vista a texto/valores
- THEN aparece `"Vencido"` y no `"Sla breached"` (el test usa la forma exacta de `Part` que ya usa `widgetViews.test.ts`)

#### Scenario: no regresiona los otros
- GIVEN `SLA_OK` y `SLA_WARNING`
- WHEN se renderizan
- THEN `"En tiempo"` y `"En riesgo"` siguen igual

---

## Matriz de trazabilidad (requisito → lote)

| Requisito | L0 | L1 | L2 | L3 | L4 | L5 | L6 |
|---|---|---|---|---|---|---|---|
| WDP-01 `extractRowSets` | formas | | | X | | | |
| WDP-02 contrato/flags/aggs | | | | X | | | |
| WDP-03 `flattenRows`/unpivot | | | | X | | | |
| WDP-04 `bucketTime` | | | | X | | | |
| WDP-05 agregación | | | | X | | | |
| WDP-06 `outerJoin` | | | | X | | | |
| WDP-07 parcialidad/clasificación | | | | X | | | |
| WDP-08 `chartModel`/`formatByUnit` | | | | X | | usa | |
| WDP-09 `runWidget` | | | | X | | usa | |
| WDP-10 `validateWidget` | | | | X | | usa | |
| WDP-11 `mapWithLimit` + `createLimiter` | | | | X (`createLimiter` agregado en el arreglo MED-04) | | usa | |
| WDP-12 `SLA_BREACHED` | | | | X | | | |

Orden TDD sugerido dentro de L3: `timeBuckets` → `aggregate` → `rowSets` → `flatten` → `partial` → `join` → `chartModel`+`formatByUnit` → `validateWidget` → `concurrency` → `runWidget` → `SLA_BREACHED`.

## Riesgos y notas

- `runWidget.ts` y `concurrency.ts` no figuran en la lista de archivos de la propuesta (§7) pero son necesarios para mantener los componentes finos; se agregan a L3.
- `formatByUnit` en `format.ts` (existente) exige extender o crear `format.test.ts`.
- Los textos de avisos son parte del contrato (los tests los comparan literalmente).
