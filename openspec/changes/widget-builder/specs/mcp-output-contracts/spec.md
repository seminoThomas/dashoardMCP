# mcp-output-contracts — Especificación (capability NUEVA, repo MCP)

## Propósito

Que cada tool del MCP declare, como contrato, la **forma de su resultado** (`outputSchema`) con anotaciones propias (`x-*`), de modo que el Dashboard arme el constructor de gráficos **sin heurística** y que una tool nueva con `outputSchema` aparezca en el constructor sin tocar el Dashboard.

Repo: `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`. Rama de trabajo: `feat/output-contracts` (NUNCA `main`: el push a `main` deploya a producción).
Lotes: L1 (infraestructura + 10 tools de los widgets actuales), L6 (resto de lecturas no-STUB).

## Convenciones del documento

- Archivo nuevo `src/outputContracts.ts`. Importa **`import { z } from "zod/v4"`** (NO `"zod"`: v3 no emite keywords custom). `opsCatalog.ts` sigue en zod v3 y NO se toca.
- Los tests viven en `src/outputContracts.test.ts` (`node:test` + `node:assert/strict`, imports con extensión `.js`, títulos en español) y **DEBEN agregarse a la lista explícita de `npm test`** en `package.json` línea `"test"`.
- "Tool contratada" = tiene entrada en `OUTPUT_CONTRACTS`. "Tool opaca" = entrada en `OPAQUE_TOOLS` (solo lecturas) o cualquier escritura (usa `opaqueContract` implícito).
- Ejemplos JSON basados en `live-shapes.md`; los valores numéricos son ilustrativos y no contienen datos personales.

## Vocabulario de anotaciones (contrato cerrado)

| Clave `x-*` | Dónde va | Valores | Significado |
|---|---|---|---|
| `x-role` | propiedad hoja | `"time"` \| `"dimension"` \| `"measure"` | Rol en el cruce |
| `x-unit` | hoja `measure` | `"count"` \| `"pct"` \| `"mxn"` \| `"ms"` \| `"s"` \| `"h"` \| `"score"` | Unidad (cerrada) |
| `x-agg-default` | hoja `measure` | `"sum"` \| `"avg"` \| `"min"` \| `"max"` \| `"count"` | Agregación por defecto |
| `x-additive` | hoja `measure` | `false` (ausente = aditiva) | `false` ⇒ tasa/percentil/promedio: no se suma |
| `x-numeric-string` | hoja `measure` | `true` | El valor llega como string numérico (ej. `amount` de deals) |
| `x-grain` | hoja `time` o `x-key` | `"hour"` \| `"day"` \| `"week"` | La fecha YA viene agrupada a ese grano |
| `x-tz` | hoja `time` o `x-key` | `"utc"` \| `"cdmx"` (ausente = `"cdmx"`) | Huso con el que n8n bucketizó |
| `x-rows` | nodo array / mapa / record | `{ "id": string, "label": string }` | Marca el nodo que contiene filas; la ruta se DERIVA al recorrer |
| `x-key` | nodo mapa (con `x-rows`) | `{ "name": string, "x-role": "time"\|"dimension", "x-grain"?, "x-tz"? }` | Nombre y rol de la clave del mapa |
| `x-value-name` | nodo mapa de escalares | string (default `"valor"`) | Nombre de la columna valor |
| `x-flag` | hoja booleana/nullable | `"partial"` | Esta hoja indica muestra parcial/truncada |
| `x-partial-when` | hoja con `x-flag` | `true` (default) \| `false` \| `"non-null"` | Valor que significa "parcial" |
| `x-requires-one-of` | raíz del `outputSchema` | `string[][]` (ej. `[["session_id","phone"]]`) | Args "uno u otro" que el `inputSchema` no declara |
| `x-pii` | hoja o propiedad | `true` | Datos personales: no se ofrece como dimensión sin aviso |
| `x-shape` | raíz del `outputSchema` | `"opaque"` | Tool sin contrato de datos |

---

## Requirements

### Requirement: MOC-01 Helpers de contrato en `src/outputContracts.ts`

El módulo MUST exportar exactamente estos helpers (todos devuelven schemas zod v4 permisivos y aplican `.meta({...})`):

```ts
export const UNITS = ["count","pct","mxn","ms","s","h","score"] as const;
export type Unit = (typeof UNITS)[number];
export type Grain = "hour" | "day" | "week";
export type Agg = "sum" | "avg" | "min" | "max" | "count";

export function time(opts?: { grain?: Grain; tz?: "utc" | "cdmx" }): z.ZodType;           // string, nullish, x-role:"time"
export function dimension(opts?: { pii?: boolean }): z.ZodType;                          // string|number|boolean, nullish, x-role:"dimension"
export function measure(unit: Unit, opts?: { agg?: Agg; additive?: boolean }): z.ZodType; // number, nullish, x-role:"measure", x-unit
export function measureFromString(unit: Unit, opts?: { agg?: Agg }): z.ZodType;          // string|number, nullish, + x-numeric-string:true
export function partialFlag(when?: true | false | "non-null"): z.ZodType;                // boolean|string|null, nullish, x-flag:"partial"
export function rowsArray(id: string, label: string, item: z.ZodObject): z.ZodType;      // z.array(item).nullish() + x-rows
export function rowsMap(id: string, label: string, key: { name: string; role: "time"|"dimension"; grain?: Grain; tz?: "utc"|"cdmx" }, value: z.ZodType, valueName?: string): z.ZodType; // z.record(z.string(), value).nullish() + x-rows + x-key
export function rowsRecord(id: string, label: string, shape: Record<string, z.ZodType>): z.ZodType; // z.looseObject(shape).nullish() + x-rows
export function obj(shape: Record<string, z.ZodType>): z.ZodObject;                      // SIEMPRE z.looseObject
export function requiresOneOf<T extends z.ZodType>(schema: T, groups: string[][]): T;    // .meta({"x-requires-one-of": groups})
export function envelope(data: z.ZodType): z.ZodObject;
export const opaqueContract: z.ZodObject;                                                // envelope(z.unknown()) + x-shape:"opaque"
export const OUTPUT_CONTRACTS: Record<string, z.ZodObject>;
export const OPAQUE_TOOLS: Record<string, string>;                                       // toolName -> motivo (no vacío)
export function outputSchemaFor(toolName: string): z.ZodObject;                          // contrato | opaqueContract
```

- `x-pii` se aplica con `dimension({pii:true})` y, para strings de texto libre no-dimensión, con `pii(schema)` (helper extra: `export function pii<T extends z.ZodType>(s: T): T` → `.meta({"x-pii": true})`).
- `envelope(data)` MUST ser `z.looseObject({ ok: z.boolean(), data: data.nullish(), error: z.string().nullish(), trace_id: z.string().nullish(), took_ms: z.number().nullish(), job_id: z.string().nullish() })`.
- Ningún helper MUST usar `z.object(...)` ni `.strict()`; todo objeto de salida es `z.looseObject` (o `obj`).
- Todo campo observado `null` en `live-shapes.md` MUST ser `nullish` (los helpers ya lo son). Los números MUST ser `z.number()` (nunca `.int()`).

#### Scenario: `time()` anota rol, grano y huso
- GIVEN `time({ grain: "day", tz: "utc" })`
- WHEN se convierte con `z.toJSONSchema(z.looseObject({ periodo: time({grain:"day",tz:"utc"}) }), { io: "output", target: "draft-7" })`
- THEN el nodo `properties.periodo` (o la rama no-null de su `anyOf`) contiene `"x-role":"time"`, `"x-grain":"day"`, `"x-tz":"utc"`

#### Scenario: `measure` no aditiva
- GIVEN `measure("pct", { agg: "avg", additive: false })`
- WHEN se serializa a JSON Schema
- THEN el nodo tiene `"x-role":"measure"`, `"x-unit":"pct"`, `"x-agg-default":"avg"`, `"x-additive":false`

#### Scenario: `measure` aditiva no emite `x-additive`
- GIVEN `measure("count")`
- WHEN se serializa
- THEN el nodo tiene `x-unit:"count"` y NO tiene la clave `x-additive` (ni `x-agg-default` salvo que se haya pasado `agg`)

#### Scenario: unidad fuera de la lista cerrada
- GIVEN una llamada `measure("usd" as never)`
- WHEN corre en runtime
- THEN lanza `Error("x-unit inválida: usd")` (validación contra `UNITS`)

#### Scenario: `.meta()` sobre un wrapper nullish
- GIVEN un helper que devuelve `z.number().nullish()` con meta
- WHEN se serializa
- THEN el test documenta en qué nodo cae la meta (propiedad o rama `anyOf`) y el extractor del Dashboard (spec `widget-data-pipeline`, WDP-01) acepta AMBAS posiciones

---

### Requirement: MOC-02 `structuredContent` y `outputSchema` visibles por el protocolo (test trazador)

Antes de contratar tools, el primer test rojo de `outputContracts.test.ts` MUST demostrar con `InMemoryTransport` (`@modelcontextprotocol/sdk/inMemory.js`) que (a) `tools/list` expone `outputSchema` con claves `x-*` generadas vía `.meta()` y (b) `tools/call` devuelve `structuredContent` igual al envelope.

#### Scenario: `tools/list` expone anotaciones
- GIVEN un `McpServer` con una tool `t` registrada con `registerTool("t", { outputSchema: envelope(obj({ n: measure("count") })) }, cb)`
- WHEN un `Client` conectado por `InMemoryTransport.createLinkedPair()` llama `listTools()`
- THEN `tools[0].outputSchema.properties.data` contiene, en algún nivel, `"x-role":"measure"` y `"x-unit":"count"`

#### Scenario: `tools/call` devuelve structuredContent
- GIVEN la tool anterior con callback que devuelve `{ content:[{type:"text",text:JSON.stringify(env)}], structuredContent: env }` y `env = {ok:true,data:{n:3},trace_id:"t1"}`
- WHEN el cliente llama `callTool({name:"t"})`
- THEN `res.structuredContent` deep-equal a `env` y `res.isError` es falsy

---

### Requirement: MOC-03 Los schemas NO emiten `additionalProperties:false`

Un test MUST recorrer recursivamente el JSON Schema (`z.toJSONSchema(schema, { io:"output", target:"draft-7" })`) de **cada** entrada de `OUTPUT_CONTRACTS` más `opaqueContract` y fallar si encuentra `additionalProperties === false` en cualquier nodo.

#### Scenario: contrato permisivo
- GIVEN `OUTPUT_CONTRACTS["obs__metrics_funnel"]`
- WHEN el test recorre su JSON Schema
- THEN no hay ningún nodo con `additionalProperties: false`

#### Scenario: campo nuevo de n8n no rompe
- GIVEN `data = { sesiones_totales: 10, campo_nuevo_de_n8n: "x" }` en una respuesta de `obs__metrics_funnel`
- WHEN se valida con `safeParse` del schema
- THEN `success === true`

---

### Requirement: MOC-04 Respuestas STUB, `{error}`, `{found:false}` y `{}` validan y NO son `isError`

Todo contrato (y `opaqueContract`) MUST aceptar, con `ok:true`, estas formas de `data`: STUB `{ "mensaje": "...", "params_recibidos": {}, "motivo_bloqueo": "..." }`; error embebido `{ "items": [], "total": 0, "error": "..." }` y `{ "error": "..." }`; `{ "found": false, "session_id": "s" }`; `{}`; `null`; ausencia de `data`. Ningún contrato MUST declarar un campo `error`, `mensaje`, `found` ni `motivo_bloqueo` con un tipo distinto de `string`/`boolean` respectivamente.

#### Scenario: STUB valida
- GIVEN el contrato de `obs__metrics_funnel` y `env = {ok:true, data:{mensaje:"pendiente",params_recibidos:{from:"2026-09-25T00:00:00Z"},motivo_bloqueo:"sin puente"}, trace_id:"t"}`
- WHEN `safeParse(env)`
- THEN `success === true`

#### Scenario: error embebido en `ok:true`
- GIVEN `env = {ok:true, data:{items:[],total:0,error:"HubSpot 401"}, trace_id:"t"}` contra `OUTPUT_CONTRACTS["conversations__sessions_active"]`
- WHEN `safeParse(env)`
- THEN `success === true`

#### Scenario: `data = {}` y `data = null`
- GIVEN `{ok:true,data:{}}` y `{ok:true,data:null}`
- WHEN se validan contra cualquier contrato
- THEN ambos validan

#### Scenario: end-to-end sin isError
- GIVEN un servidor con `registerTools` y `callN8n` falso que devuelve `{ok:true,data:{mensaje:"TODO",motivo_bloqueo:"x"},trace_id:"t"}` para una tool contratada
- WHEN el cliente llama la tool por `InMemoryTransport`
- THEN `res.isError` es falsy y `res.structuredContent.data.mensaje === "TODO"`

---

### Requirement: MOC-05 Contratos de las 10 tools de los widgets actuales (L1)

`OUTPUT_CONTRACTS` MUST contener exactamente estas 10 entradas en L1, con los row sets (`x-rows`) indicados. `path` derivado = `data.` + nombre de propiedad. Todos los campos listados son `nullish`; campos no listados se toleran por `looseObject`.

| Tool | Row sets (`id` → ruta, kind) | Columnas con rol |
|---|---|---|
| `conversations__sessions_active` | `items` → `data.items` (array, "Sesiones") | `session_id` dim · `telefono` dim **pii** · `etapa` dim · `etapa_detalle` dim · `estado_fsm` dim · `sla` dim · `ultimo_evento_en` time. Escalares: `total` measure count, `ventana_horas` measure h |
| `conversations__intents_distribution` | `items` → `data.items` (array, "Intenciones") | `intencion` dim · `periodo` time `x-tz:"utc"` · `count` measure count. `total` measure count, `group_by` string |
| `crm__pipeline_stats` | `por_etapa` → `data.por_etapa` (map, key `{name:"etapa",role:"dimension"}`, valor objeto) · `por_moneda` → `data.deals_por_moneda` (map, key `{name:"moneda",role:"dimension"}`, valor escalar `measure("count")`) | por_etapa: `count` measure count, `monto` measure mxn. `total_deals_en_pagina` count, `monto_total` mxn, `moneda_detectada` dim, `alerta_moneda_mixta` string, `pagina_completa` `partialFlag(false)` |
| `obs__metrics_funnel` | `funnel` → `data` (record, "Embudo"; ver reglas de modelado) | record con `sesiones_totales`, `leads_identificados`, `leads_registrados_hubspot`, `cotizaciones_enviadas` (measure count) y `tasa_lead_a_registro_pct`, `tasa_registro_a_cotizacion_pct` (measure pct, agg avg, additive false) |
| `handoff__handoffs_response_time` | `tiempos` (record) | `tareas_analizadas`, `tareas_sin_fecha_completado` count · `tiempo_respuesta_promedio_ms` ms avg additive false · `tiempo_respuesta_promedio_horas` h avg additive false · `metodo` string |
| `obs__metrics_latency` | `respuesta_por_mensaje` → `data.respuesta_por_mensaje` (array, "Latencia por workflow") · `por_ruta` → `data.clasificacion_a_respuesta_por_ruta` (map, key `{name:"ruta",role:"dimension"}`, valor objeto) | fila: `workflow` dim · `workflow_id` dim · `respuesta_por_mensaje.{cantidad count, promedio_s/p50_s/p90_s/max_s measure s avg additive false}` · `descartadas_por_rafaga` count · `muestra.parcial` `partialFlag()` · `muestra.ejecuciones_leidas` count · `muestra.mas_antigua` time. por_ruta: mismas 5 métricas. `eventos_leidos` count |
| `obs__metrics_handoff_rate` | `resumen` (record: `sesiones`, `derivadas_a_humano`, `con_propuesta` count; `tasa_derivacion_pct` pct avg additive false) · `por_dia` → `data.por_dia` (map, key `{name:"dia",role:"time",grain:"day",tz:"cdmx"}`, valor `{sesiones count, derivadas count, tasa_pct pct avg additive false}`) · `por_intencion_inicial` (map, key `{name:"intencion",role:"dimension"}`, mismo valor) · `motivos` → `data.motivos_de_derivacion` (map, key `{name:"motivo",role:"dimension"}`, valor escalar `measure("count")`) | — |
| `obs__errors_list` | `errores` → `data.errores` (array, "Errores") · `por_workflow` → `data.por_workflow` (map, key `{name:"workflow",role:"dimension"}`, valor `measure("count")`) | errores: `execution_id` dim · `workflow` dim · `workflow_id` dim · `inicio` time · `fin` time · `modo` dim · `nodo_con_error` dim · `mensaje` string. `total` count. `muestra.parcial` `partialFlag()`, `muestra.ejecuciones_con_error_leidas` count |
| `obs__ai_runs` | `por_agente` → `data.por_agente` (array, "Agentes") | `agente` dim · `workflow_id` dim · `corridas`, `exitosas`, `fallidas`, `usaron_modelo_de_respaldo` count · `tasa_respaldo_pct` pct avg additive false · `duracion.{cantidad count, promedio_s/p50_s/p90_s/max_s s avg additive false}` · `muestra.parcial` `partialFlag()` · `errores_modelo_principal` z.record(string, number) SIN `x-rows` · `ultimas` z.array(looseObject) SIN `x-rows` |
| `delivery__deliveries_list` | `entregas` → `data.entregas` (array, "Entregas") · `por_accion` → `data.por_accion` (map, key `{name:"accion",role:"dimension"}`, valor `measure("count")`) · `por_desenlace` → `data.por_desenlace` (map, key `{name:"desenlace",role:"dimension"}`, valor `measure("count")`) | entregas: `timestamp` time · `session_id` dim · `telefono` dim **pii** · `accion` dim · `desenlace` dim · `respuesta` string **pii**. `total`, `sesiones` count. `truncado` `partialFlag()` |

Reglas de modelado (aplican a todas):
- Los row sets de tipo **record** se declaran con `rowsRecord(id, label, shape)` sobre un campo sintético; como `data` mismo es el objeto de escalares, el schema de `data` MUST ser `rowsRecord("funnel","Embudo",{...})` (id `funnel`, ruta derivada `data`). Para `handoffs_response_time` el id es `tiempos` (ruta `data`).
- `obs__metrics_handoff_rate` mezcla un record en `data` (`resumen`, ruta `data`) con mapas en propiedades: el schema de `data` es `rowsRecord("resumen","Resumen",{sesiones,..., por_dia: rowsMap(...), por_intencion_inicial: rowsMap(...), motivos_de_derivacion: rowsMap(...)})`; el extractor (WDP-01) MUST aplanar solo las propiedades escalares del record y descender por las demás buscando row sets anidados.
- Las claves de mapas se declaran con `additionalProperties` (zod `z.record(z.string(), ...)`), nunca enumeradas.
- `por_dia` llega **desordenado**: el contrato no ordena; el pipeline sí (WDP-05).
- Campos de tiempo son `string` (llegan ISO con offset CDMX por `timezone.ts`), nunca `number`.

#### Scenario: `tools/list` expone las 10 con `x-role`
- GIVEN el servidor real con `registerTools`
- WHEN el cliente lista tools
- THEN para cada una de las 10 hay `outputSchema` y al menos un nodo con `x-rows` y al menos un `x-role`

#### Scenario: `por_dia` como mapa con clave de tiempo
- GIVEN `OUTPUT_CONTRACTS["obs__metrics_handoff_rate"]` serializado
- WHEN se busca el nodo `data.properties.por_dia` (o su rama `anyOf` no-null)
- THEN tiene `"x-rows":{"id":"por_dia","label":"Por día"}`, `"x-key":{"name":"dia","x-role":"time","x-grain":"day","x-tz":"cdmx"}` y `additionalProperties` es un objeto con propiedad `tasa_pct` anotada `x-unit:"pct"`, `x-additive:false`

#### Scenario: flag de muestra parcial con polaridad invertida
- GIVEN `OUTPUT_CONTRACTS["crm__pipeline_stats"]`
- WHEN se serializa
- THEN `data.properties.pagina_completa` tiene `"x-flag":"partial"` y `"x-partial-when":false`

#### Scenario: PII marcada
- GIVEN `OUTPUT_CONTRACTS["delivery__deliveries_list"]`
- WHEN se serializa `data.properties.entregas.items.properties.telefono`
- THEN contiene `"x-pii":true`; lo mismo para `respuesta`

#### Scenario: fixture real valida
- GIVEN el JSON de ejemplo

```json
{ "ok": true, "trace_id": "t-1", "took_ms": 2100,
  "data": { "rango": { "desde": "2026-09-25T00:00:00-06:00", "hasta": "2026-10-02T00:00:00-06:00", "por_defecto": false },
    "sesiones": 120, "derivadas_a_humano": 18, "tasa_derivacion_pct": 15, "con_propuesta": 7,
    "por_intencion_inicial": { "SERVICIO": { "sesiones": 70, "derivadas": 10, "tasa_pct": 14.3 }, "FAQ": { "sesiones": 30, "derivadas": 2, "tasa_pct": 6.7 } },
    "por_dia": { "2026-10-01": { "sesiones": 20, "derivadas": 3, "tasa_pct": 15 }, "2026-09-29": { "sesiones": 18, "derivadas": 2, "tasa_pct": 11.1 } },
    "motivos_de_derivacion": { "DECISION_DEL_BOT": 18 }, "nota": "ok" } }
```
- WHEN se valida contra `OUTPUT_CONTRACTS["obs__metrics_handoff_rate"]`
- THEN `success === true`

---

### Requirement: MOC-06 Tools sin contrato: schema opaco explícito y exhaustividad

Toda tool de `READ_ONLY_TOOLS` (`src/readOnlyOps.ts`) MUST estar en `OUTPUT_CONTRACTS` XOR `OPAQUE_TOOLS` (con motivo no vacío). Toda tool NO de lectura (escritura) MUST usar `opaqueContract` y NO aparece en `OPAQUE_TOOLS`. `outputSchemaFor(name)` MUST devolver el contrato, o `opaqueContract` si es opaca/escritura, y MUST lanzar `Error("Tool desconocida: <name>")` si no está en el catálogo. En L1, `OPAQUE_TOOLS` lista las lecturas aún no contratadas (con motivo `"pendiente L6"` o `"STUB: n8n no implementó la op"` o `"TXT: catálogo sin sentido de gráfico"`).

Test de exhaustividad (patrón de `readOnlyOps.test.ts:14-27`): (a) toda lectura del catálogo está en exactamente una lista; (b) ninguna lista referencia tools inexistentes; (c) `OPAQUE_TOOLS` no contiene escrituras; (d) toda motivo es string no vacío; (e) al cierre de L6, ningún motivo es `"pendiente L6"`.

#### Scenario: lectura sin clasificar
- GIVEN una lectura `X` presente en `READ_ONLY_TOOLS` pero ausente en ambas tablas
- WHEN corre el test de exhaustividad
- THEN falla con mensaje que incluye `X`

#### Scenario: tool en las dos listas
- GIVEN una tool en `OUTPUT_CONTRACTS` y en `OPAQUE_TOOLS`
- WHEN corre el test
- THEN falla indicando la duplicada

#### Scenario: escritura usa schema opaco implícito
- GIVEN la tool de escritura `handoff__handoffs_create`
- WHEN se llama `outputSchemaFor("handoff__handoffs_create")`
- THEN devuelve `opaqueContract` y su JSON Schema tiene `"x-shape":"opaque"` en la raíz

#### Scenario: nombre inexistente
- GIVEN `outputSchemaFor("no__existe")`
- WHEN se invoca
- THEN lanza `Error("Tool desconocida: no__existe")`

---

### Requirement: MOC-07 `x-requires-one-of` para args "uno u otro"

Las tools cuyo `inputSchema` no expresa un requisito condicional MUST declararlo con `requiresOneOf(schema, groups)` en la raíz del `outputSchema`. Al cierre de L6: `intake__intakes_checklist` → `[["session_id","phone"]]`; `crm__contacts_summary` → `[["contact_id","phone"]]`.

#### Scenario: declarado en la raíz
- GIVEN `OUTPUT_CONTRACTS["intake__intakes_checklist"]` (L6)
- WHEN se serializa
- THEN la raíz del JSON Schema tiene `"x-requires-one-of":[["session_id","phone"]]`

#### Scenario: helper compone con otras anotaciones
- GIVEN `requiresOneOf(envelope(obj({})), [["a","b"]])`
- WHEN se serializa
- THEN la raíz conserva `type:"object"` y agrega `x-requires-one-of`

---

### Requirement: MOC-08 Flags de muestra parcial y PII por tool (L1 + L6)

Cada tool contratada que trunque, pagine o muestree MUST marcar su flag con `partialFlag(...)`: `muestra.parcial` (latency, errors, ai_runs, flow_*), `muestra_parcial` (flow_health/failures/hotspots), `truncado` (deliveries), `pagina_completa` con `when:false` (pipeline_stats), `next_cursor` con `when:"non-null"` (listas paginadas: sessions_list, handoffs_list, tickets_list, deals_list, followups_missing_folio, intakes_list, exceptions_list). Todo campo con datos personales observados (`telefono`, `expediente`, `owner_nombre`, `respuesta`, `cuerpo`, `owner_id`) MUST llevar `x-pii:true`.

#### Scenario: lista paginada
- GIVEN `OUTPUT_CONTRACTS["conversations__sessions_list"]` (L6)
- WHEN se serializa `data.properties.next_cursor`
- THEN tiene `"x-flag":"partial"` y `"x-partial-when":"non-null"`

#### Scenario: `expediente` no es dimensión ofrecible
- GIVEN `OUTPUT_CONTRACTS["intake__intakes_list"]` (L6)
- WHEN se serializa `items.items.properties.expediente`
- THEN tiene `x-pii:true` y NO tiene `x-role` (no se ofrece como columna)

---

### Requirement: MOC-09 Mock alineado a formas reales y fixtures validadas

`mock/fixtures.ts` MUST tener, para cada una de las 10 tools de MOC-05, una fixture cuyo `data` replique la forma de `live-shapes.md` (claves `items`/`total`/`ventana_horas`; `group_by`/`items`/`count`; `por_etapa` como MAPA `{etapa:{count,monto}}`; funnel como escalares; `por_dia` como mapa; etc.), con claves `dominio.op` (ej. `conversations.sessions.active`, `obs.metrics.funnel`, `crm.pipeline.stats`, `delivery.deliveries.list`). Un test MUST validar cada fixture contra su `OUTPUT_CONTRACTS[tool]` (envelope `{ok:true,data:fixture(params),trace_id:"t"}`). En L6, toda tool nueva contratada con fixture en el mock MUST cumplir lo mismo.

#### Scenario: fixture alineada
- GIVEN `fixtures["crm.pipeline.stats"]({})`
- WHEN se valida con el contrato de `crm__pipeline_stats`
- THEN `success === true` y `data.por_etapa` es un objeto (no un array)

#### Scenario: fixture desalineada falla el test
- GIVEN una fixture de `conversations.sessions.active` con `{total, sesiones:[...]}` (forma vieja)
- WHEN corre el test de fixtures
- THEN falla porque falta `items` (la propiedad `items` del contrato es `rowsArray` y el test exige que la fixture la provea)

#### Scenario: `mcpGateway.integration.test.ts` del Dashboard sigue verde
- GIVEN el mock alineado y el MCP real con `outputSchema`
- WHEN el test del Dashboard llama `conversations__sessions_active`
- THEN `result.ok === true`

---

### Requirement: MOC-10 Contratos del resto de lecturas no-STUB (L6)

En L6, en tandas por dominio con prioridad: `handoff__handoffs_sentiment_trend` (`items` array con `periodo` time `x-tz:"utc"` `x-grain:"day"`, `sentimiento` dim, `count` measure), `conversations__sessions_list`, `crm__tickets_list`, `crm__deals_list` (`amount` con `measureFromString("mxn")`), `handoff__handoffs_list`/`handoffs_stats` (`items` con la clave de dimensión según `group_by`: se declaran `motivo` y `sentimiento` ambos como `dimension`), `intake__*`, `crm__*_list` de actividades, `jira__issues_search`, `obs__flow_*`, `followup__followups_missing_folio`, `delivery__quotes_time_to_quote`, `handoff__handoffs_error_rate`. Las tools con forma no observada (`items: []` en `live-shapes.md`) MUST re-sondearse con otro rango antes de contratarse, o quedar en `OPAQUE_TOOLS` con motivo `"forma no observada"`.

#### Scenario: deals con monto string
- GIVEN `OUTPUT_CONTRACTS["crm__deals_list"]`
- WHEN se serializa `items.items.properties.amount`
- THEN tiene `"x-role":"measure"`, `"x-unit":"mxn"`, `"x-numeric-string":true`

#### Scenario: cierre de L6
- GIVEN el test de exhaustividad en L6
- WHEN corre
- THEN las únicas opacas son STUB/TXT/"forma no observada" con motivo, y ninguna dice `"pendiente L6"`

---

### Requirement: MOC-11 Piso del SDK

`package.json` del MCP MUST declarar `"@modelcontextprotocol/sdk": "^1.30.0"`. `zod` queda en `^3.23.8` (el subpath `zod/v4` ya existe en 3.25.x instalado).

#### Scenario: piso
- GIVEN `package.json`
- WHEN se lee `dependencies["@modelcontextprotocol/sdk"]`
- THEN es `"^1.30.0"`

---

## Matriz de trazabilidad (requisito → lote)

| Requisito | L0 | L1 | L2 | L3 | L4 | L5 | L6 |
|---|---|---|---|---|---|---|---|
| MOC-01 helpers | | X | | | | | |
| MOC-02 test trazador | | X | | | | | |
| MOC-03 sin additionalProperties:false | | X | | | | | X |
| MOC-04 STUB/error/found:false | | X | | | | | X |
| MOC-05 10 tools actuales | X (formas) | X | | | | | |
| MOC-06 opacas + exhaustividad | | X | | | | | X (cierre) |
| MOC-07 x-requires-one-of | | helper | | | | | X |
| MOC-08 flags y PII | | X (las 10) | | | | | X |
| MOC-09 mock alineado | | X | | | | | X |
| MOC-10 resto de lecturas | X (formas) | | | | | | X |
| MOC-11 piso SDK | | X | | | | | |
