# Diseño: widget-builder (constructor de gráficos en "Datos")

Fecha: 2026-10-02 · Store: openspec · Engram: `dashboard-mcp` / `sdd/widget-builder/design`
Insumos: `proposal.md`, `exploration.md`, `live-shapes.md` (misma carpeta). Repos: **DASH** = `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`, **MCP** = `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`.

> Este documento define el **CÓMO**. El QUÉ (requisitos/escenarios) lo escriben las specs en `specs/<capability>/spec.md`. Si una spec contradice algo de acá, manda la decisión firme del proposal; avisar en revisión.
> Nota de tamaño: la skill pide <800 palabras, pero el orquestador pidió explícitamente un diseño "SUPER completo" con código concreto porque lo implementa DeepSeek. Se priorizó lo segundo.

---

## 0. Reglas para quien implementa (leer primero)

1. **Nunca compilar/buildear** (`npm run build` prohibido). Verificación = `npm test` + `npm run typecheck` en el repo tocado.
2. **MCP: rama `feat/output-contracts`**. Nunca commitear ni pushear a `main` del MCP (deploy automático a producción).
3. **Strict TDD**: por cada función pura, primero el test rojo, después la implementación mínima, después refactor.
4. **MCP: cada archivo de test nuevo se agrega a mano a la línea `"test"` de `MCP/package.json`** (lista explícita; si no, no corre nunca y no avisa).
5. Imports: MCP usa `./x.js` (NodeNext); DASH server usa `./x.js`; DASH web usa `./x` sin extensión.
6. Sin datos personales en fixtures: teléfonos `"+520000000001"`, sesiones `"sesion-0001"`, nombres `"Asesor A"`.
7. Los tests del MCP que importan `registerTools` necesitan `process.env.N8N_BASE_URL`/`N8N_MCP_KEY` seteados ANTES del import dinámico (patrón actual de `registerTools.test.ts`).
8. **Gotcha de `rootDir`**: `MCP/tsconfig.json` tiene `rootDir: "src"` e `include: ["src/**/*.ts"]`. Un archivo de `src/` que importe `../mock/...` rompe `npm run typecheck` (TS6059). Por eso los fixtures de contrato viven en `src/contracts/fixtures.ts` y es **el mock el que importa de `src/`**, nunca al revés.

---

## 1. Arquitectura general

```
                         ┌───────────────────────────── MCP (repo MCP) ─────────────────────────────┐
 n8n WF-API-*  ──POST──▶ │ n8nClient.callN8n ──▶ N8nResponse {ok,data,error?,trace_id,took_ms?,job_id?} │
                         │        │                                                                  │
                         │        ▼                                                                  │
                         │ registerTools.toCallToolResult()                                          │
                         │   content[0].text = JSON(envelope)   (igual que hoy, compat chat IA)       │
                         │   structuredContent = MISMO envelope (JSON-limpio)                        │
                         │                                                                           │
                         │ server.registerTool(name, {description, inputSchema(v3), outputSchema(v4),│
                         │                           annotations:{readOnlyHint}}, cb)                │
                         │ outputSchema = contracts/index.outputSchemaFor(name)                      │
                         │   ├─ contratado: envelope(dataObject({... role.*, rowsArray/rowsMap ...}))│
                         │   └─ opaco:      envelope(z.unknown(), {"x-shape":"opaque"})               │
                         └──────────────────────────────┬────────────────────────────────────────────┘
                                                        │ tools/list (JSON Schema draft-7 con x-*)
                                                        │ tools/call (structuredContent)
 ┌──────────────────────────── DASH server ─────────────▼───────────────────────────────────────────┐
 │ mcpGateway ─▶ tools.toToolInfo (+outputSchema)   tools.parseToolResult (prefiere structuredContent)│
 │ ToolService.getCatalog (TTL 60s)  ToolService.call (+caché/dedupe lecturas 30s, clave tool+hash)   │
 │ app.ts:  GET /api/tools   POST /api/tools/:name/call   /api/boards* ──▶ BoardStore ──▶ data/boards.json
 │                                                                (mutex, tmp+rename, .bak, version)  │
 └───────────────────────────────────────────┬──────────────────────────────────────────────────────┘
                                             │ fetch (Bearer DASHBOARD_TOKEN)
 ┌──────────────────────────── DASH web ─────▼──────────────────────────────────────────────────────┐
 │ App ─▶ DataView (sub-vista "Indicadores" | "Mis tableros")                                        │
 │          └─ BoardsView ─▶ BoardWidgetCard ─ useWidgetData (N llamadas en paralelo) ─┐             │
 │                         └▶ WidgetEditor (SourcePicker, rowSet, medidas, llave, gráfico)│             │
 │                                                                                     ▼             │
 │  lib/pipeline (PURO, TDD):                                                                        │
 │   schemaWalk.extractRowSets(outputSchema) ─▶ flatten.flattenRowSet ─▶ timeBuckets.bucketTime      │
 │   ─▶ aggregate.aggregate / pivotScalars.unpivotRecord ─▶ join.outerJoin (+fillBuckets)            │
 │   ─▶ chartModel.toChartModel ─▶ warnings   (orquestado por runWidget.computeWidget)               │
 │                                                                                     ▼             │
 │  ChartView (React.lazy, Recharts 2.15.x, ResponsiveContainer)  ◀── paleta --series-1..8          │
 └───────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Principios:
- **El contrato manda**: el front no adivina; todo rol/unidad/fila sale de `x-*` del `outputSchema`. `detectShape` queda solo para los 14 widgets viejos y el chat.
- **Schema permisivo en runtime, riguroso en tests**: el SDK valida `structuredContent` contra el schema; STUB/`{}`/`{error}`/`{found:false}` tienen que pasar. La rigurosidad está en `src/contracts/contracts.test.ts` con fixtures reales.
- **Pipeline puro en el navegador**; el servidor solo persiste configuración y cachea lecturas idénticas.

---

## 2. MCP (repo `MCP`)

### 2.1 Archivos

| Ruta | Acción | Qué |
|---|---|---|
| `MCP/src/outputContracts.ts` | Crear | Helpers zod/v4: `role.*`, `cell.*`, `text`, `pii`, `flag.*`, `rowsArray`, `rowsMap`, `dataObject`, `envelope`, `opaqueEnvelope`, tipos `Unit/Grain/Agg` |
| `MCP/src/contracts/shared.ts` | Crear | Piezas reutilizables (`rango()`, `statsS()`, `sessionRow()`) |
| `MCP/src/contracts/obs.ts` | Crear | Contratos `obs__metrics_handoff_rate`, `obs__metrics_funnel`, `obs__metrics_latency`, `obs__errors_list`, `obs__ai_runs` |
| `MCP/src/contracts/crm.ts` | Crear | `crm__pipeline_stats` (L6: deals/tickets) |
| `MCP/src/contracts/conversations.ts` | Crear | `conversations__intents_distribution`, `conversations__sessions_active` |
| `MCP/src/contracts/handoff.ts` | Crear | `handoff__handoffs_response_time` |
| `MCP/src/contracts/delivery.ts` | Crear | `delivery__deliveries_list` |
| `MCP/src/contracts/index.ts` | Crear | `OUTPUT_CONTRACTS`, `OPAQUE_TOOLS`, `outputSchemaFor(name)` |
| `MCP/src/contracts/fixtures.ts` | Crear | `CONTRACT_FIXTURES` (formas de live-shapes, sin PII) + `EDGE_DATA` |
| `MCP/src/registerTools.ts` | Modificar | `server.tool` → `server.registerTool`; `outputSchema`; `structuredContent`; inyección de `call` |
| `MCP/src/registerTools.test.ts` | Reescribir | Fake con `registerTool(name, config, cb)` |
| `MCP/src/outputContracts.test.ts` | Crear | **Primer test rojo**: `InMemoryTransport` + `.meta()` en `tools/list` + `structuredContent` |
| `MCP/src/contracts/contracts.test.ts` | Crear | Exhaustividad, fixtures vs schema, sin `additionalProperties:false`, x-* válidos |
| `MCP/mock/fixtures.ts` | Modificar | Las 10 tools devuelven `CONTRACT_FIXTURES[tool][0]` |
| `MCP/package.json` | Modificar | `"@modelcontextprotocol/sdk": "^1.30.0"`; línea `test` con los 2 tests nuevos |

### 2.2 Vocabulario de anotaciones (cerrado)

| Keyword | Dónde | Valores | Semántica |
|---|---|---|---|
| `x-role` | propiedad escalar | `"time"\|"dimension"\|"measure"` | rol para el constructor; sin `x-role` = columna informativa (solo tabla) |
| `x-unit` | medida | `count\|pct\|mxn\|ms\|s\|h\|score` | formato y aditividad |
| `x-agg-default` | medida | `sum\|avg\|min\|max` | agregación sugerida |
| `x-additive` | medida | boolean | `false` ⇒ el editor no ofrece `sum` (tasas, promedios, percentiles) |
| `x-grain` | tiempo | `hour\|day\|week` | la fuente ya viene bucketizada a ese grano |
| `x-tz` | tiempo | `"cdmx"\|"utc"` | huso en que la fuente estampa/bucketiza (default `cdmx`) |
| `x-pii` | escalar | `true` | nunca se muestra ni se usa como llave; solo `count_distinct` |
| `x-rows` | nodo array/record/objeto | `{id,label,kind?}` | marca un conjunto de filas; la ruta se deriva al recorrer |
| `x-key` | nodo mapa (`x-rows.kind:"map"`) | `{name,role,grain?,tz?}` | cómo se llama y qué rol tiene la clave del mapa |
| `x-flag` + `x-flag-when` | escalar | `"partial"` + `true\|false\|"non-null"` | muestra parcial: `true` ⇒ parcial si vale true; `false` ⇒ parcial si vale false (`pagina_completa`); `"non-null"` ⇒ parcial si hay valor (`next_cursor`) |
| `x-requires-one-of` | raíz del envelope | `string[][]` | grupos de args donde al menos uno es obligatorio (lo que `inputSchema` v3 no expresa) |
| `x-shape` | raíz del envelope | `"opaque"` | sin contrato: el constructor la oculta |
| `x-contract` | raíz del envelope | `"anepsa/v1"` | versión del vocabulario |

### 2.3 `MCP/src/outputContracts.ts` (código)

```ts
import { z } from "zod/v4";

/**
 * Helpers para declarar outputSchema con zod v4 + anotaciones x-* (ver design.md §2.2).
 * TODO campo es `.nullable().optional()` y TODO objeto es `z.looseObject`: el SDK valida
 * structuredContent en el servidor y un STUB / {} / {error} / {found:false} con ok:true
 * TIENE que pasar. La rigurosidad vive en src/contracts/contracts.test.ts.
 *
 * Orden importante: `.meta()` se aplica DESPUÉS de `.nullable()` y ANTES de `.optional()`,
 * así el JSON Schema queda `{ anyOf:[{type:"number"},{type:"null"}], "x-role":"measure", ... }`
 * (x-* al lado del anyOf, a nivel de la propiedad).
 */

export const UNITS = ["count", "pct", "mxn", "ms", "s", "h", "score"] as const;
export type Unit = (typeof UNITS)[number];
export type Grain = "hour" | "day" | "week";
export type Tz = "cdmx" | "utc";
export type AggDefault = "sum" | "avg" | "min" | "max";
type XMeta = { [k: `x-${string}`]: unknown };

const ADDITIVE_UNITS: ReadonlySet<Unit> = new Set(["count", "mxn"]);

function measureMeta(unit: Unit, opts: { agg?: AggDefault; additive?: boolean } = {}): XMeta {
  const additive = opts.additive ?? ADDITIVE_UNITS.has(unit);
  return { "x-role": "measure", "x-unit": unit, "x-agg-default": opts.agg ?? (additive ? "sum" : "avg"), "x-additive": additive };
}

function timeMeta(opts: { grain?: Grain; tz?: Tz } = {}): XMeta {
  return { "x-role": "time", "x-tz": opts.tz ?? "cdmx", ...(opts.grain ? { "x-grain": opts.grain } : {}) };
}

/** Propiedades de objeto: siempre nullable + optional. */
export const role = {
  time: (opts?: { grain?: Grain; tz?: Tz }) => z.string().nullable().meta(timeMeta(opts)).optional(),
  dimension: (opts: { pii?: boolean; base?: "string" | "boolean" | "number" } = {}) => {
    const base = opts.base === "boolean" ? z.boolean() : opts.base === "number" ? z.number() : z.string();
    return base.nullable().meta({ "x-role": "dimension", ...(opts.pii ? { "x-pii": true } : {}) }).optional();
  },
  measure: (unit: Unit, opts?: { agg?: AggDefault; additive?: boolean }) =>
    z.number().nullable().meta(measureMeta(unit, opts)).optional(),
  /** Medida que n8n manda como string numérico (ej. `amount` de deals). El front la convierte con toMeasure(). */
  measureString: (unit: Unit, opts?: { agg?: AggDefault; additive?: boolean }) =>
    z.string().nullable().meta({ ...measureMeta(unit, opts), "x-numeric-string": true }).optional(),
};

/** Valores de mapa (z.record): NO optional (un valor de record no puede faltar), sí nullable. */
export const cell = {
  measure: (unit: Unit, opts?: { agg?: AggDefault; additive?: boolean }) => z.number().nullable().meta(measureMeta(unit, opts)),
};

/** Texto informativo sin rol (nota, metodo, mensaje de error). */
export const text = () => z.string().nullable().optional();
/** Dato personal: no se grafica ni se muestra. */
export const pii = () => z.string().nullable().meta({ "x-pii": true }).optional();

export const flag = {
  /** Parcial si vale true (muestra.parcial, truncado, muestra_parcial). */
  partial: () => z.boolean().nullable().meta({ "x-flag": "partial", "x-flag-when": true }).optional(),
  /** Parcial si vale false (pagina_completa). */
  partialWhenFalse: () => z.boolean().nullable().meta({ "x-flag": "partial", "x-flag-when": false }).optional(),
  /** Parcial si trae valor (next_cursor). */
  cursor: () => z.string().nullable().meta({ "x-flag": "partial", "x-flag-when": "non-null" }).optional(),
};

/** Lista de filas: data.items[], data.errores[], ... */
export function rowsArray(id: string, label: string, item: z.ZodType) {
  return z.array(item).nullable().meta({ "x-rows": { id, label, kind: "array" } }).optional();
}

/** Mapa clave-dato → filas (por_dia, por_etapa, motivos_de_derivacion...). */
export function rowsMap(
  id: string,
  label: string,
  key: { name: string; role: "time" | "dimension"; grain?: Grain; tz?: Tz },
  value: z.ZodType,
) {
  return z
    .record(z.string(), value)
    .nullable()
    .meta({ "x-rows": { id, label, kind: "map" }, "x-key": { ...key, ...(key.role === "time" ? { tz: key.tz ?? "cdmx" } : {}) } })
    .optional();
}

/** Objeto `data`. Con `record`, el propio objeto es un row set de 1 fila (escalares despivotables). */
export function dataObject(shape: Record<string, z.ZodType>, opts: { record?: { id: string; label: string } } = {}) {
  const obj = z.looseObject(shape);
  return opts.record ? obj.meta({ "x-rows": { ...opts.record, kind: "record" } }) : obj;
}

/** Envelope = lo que devuelve n8nClient y viaja como structuredContent. */
export function envelope(data: z.ZodType, rootMeta: XMeta = {}) {
  return z
    .looseObject({
      ok: z.boolean(),
      data: data.optional(),
      error: z.string().nullable().optional(),
      trace_id: z.string().nullable().optional(),
      took_ms: z.number().nullable().optional(),
      job_id: z.string().nullable().optional(),
    })
    .meta({ "x-contract": "anepsa/v1", ...rootMeta });
}

/** Para escrituras, STUB, TXT y lecturas aún sin contratar. */
export function opaqueEnvelope() {
  return envelope(z.unknown(), { "x-shape": "opaque" });
}
```

Notas:
- `z.number()` (no `int()`): live-shapes muestra int/float mezclados.
- `z.looseObject` emite `additionalProperties: {}`; `z.object` en `io:"output"` emitiría `additionalProperties:false` (prohibido; lo caza un test).
- No reutilizar la misma instancia de schema en dos lugares: los helpers devuelven instancias nuevas en cada llamada (evita `$ref`/`$defs` raros).

### 2.4 `MCP/src/contracts/shared.ts`

```ts
import { z } from "zod/v4";
import { flag, pii, role, text } from "../outputContracts.js";

export const rango = () =>
  z.looseObject({ desde: role.time(), hasta: role.time(), por_defecto: z.boolean().nullable().optional() }).nullable().optional();

/** Estadística de duración en segundos (latency, ai_runs.duracion). */
export const statsS = () =>
  z.looseObject({
    cantidad: role.measure("count"),
    promedio_s: role.measure("s"),
    p50_s: role.measure("s"),
    p90_s: role.measure("s"),
    max_s: role.measure("s", { agg: "max" }),
  });

/** Fila de sesión (sessions_active / sessions_list). */
export const sessionRow = () =>
  z.looseObject({
    _id: text(),
    session_id: role.dimension({ pii: true }), // puede embeber el teléfono: solo count_distinct
    telefono: pii(),
    contact_id: text(),
    etapa: role.dimension(),
    etapa_detalle: role.dimension(),
    estado_fsm: role.dimension(),
    sla: role.dimension(),
    excepcion: role.dimension(),
    desenlace: role.dimension(),
    iniciado_en: role.time(),
    ultimo_evento_en: role.time(),
  });

export const muestra = (extra: Record<string, z.ZodType>) =>
  z.looseObject({ ...extra, parcial: flag.partial() }).nullable().optional();
```

### 2.5 Contratos de las 10 tools de L1 (código completo)

`MCP/src/contracts/obs.ts`:

```ts
import { z } from "zod/v4";
import { cell, dataObject, envelope, role, rowsArray, rowsMap, text } from "../outputContracts.js";
import { muestra, rango, statsS } from "./shared.js";

const tasaPorGrupo = () =>
  z.looseObject({ sesiones: role.measure("count"), derivadas: role.measure("count"), tasa_pct: role.measure("pct") });

export const obsContracts = {
  obs__metrics_handoff_rate: envelope(
    dataObject(
      {
        rango: rango(),
        sesiones: role.measure("count"),
        derivadas_a_humano: role.measure("count"),
        tasa_derivacion_pct: role.measure("pct"),
        con_propuesta: role.measure("count"),
        por_intencion_inicial: rowsMap("por_intencion_inicial", "Por intención inicial", { name: "intencion", role: "dimension" }, tasaPorGrupo()),
        // por_dia llega DESORDENADO y en hora CDMX ("YYYY-MM-DD"): el pipeline ordena.
        por_dia: rowsMap("por_dia", "Por día", { name: "dia", role: "time", grain: "day", tz: "cdmx" }, tasaPorGrupo()),
        motivos_de_derivacion: rowsMap("motivos_de_derivacion", "Motivos de derivación", { name: "motivo", role: "dimension" }, cell.measure("count")),
        nota: text(),
      },
      { record: { id: "resumen", label: "Resumen" } },
    ),
  ),

  obs__metrics_funnel: envelope(
    dataObject(
      {
        sesiones_totales: role.measure("count"),
        leads_identificados: role.measure("count"),
        leads_registrados_hubspot: role.measure("count"),
        cotizaciones_enviadas: role.measure("count"),
        tasa_lead_a_registro_pct: role.measure("pct"),
        tasa_registro_a_cotizacion_pct: role.measure("pct"),
        nota: text(),
      },
      { record: { id: "embudo", label: "Embudo" } },
    ),
  ),

  obs__metrics_latency: envelope(
    dataObject({
      rango: rango(),
      respuesta_por_mensaje: rowsArray(
        "respuesta_por_mensaje",
        "Respuesta por workflow",
        z.looseObject({
          workflow: role.dimension(),
          workflow_id: role.dimension(),
          respuesta_por_mensaje: statsS().nullable().optional(), // columnas "respuesta_por_mensaje.p50_s", ...
          descartadas_por_rafaga: role.measure("count"),
          muestra: muestra({ ejecuciones_leidas: role.measure("count"), mas_antigua: role.time() }),
          error: text(),
        }),
      ),
      clasificacion_a_respuesta_por_ruta: rowsMap("por_ruta", "Clasificación → respuesta por ruta", { name: "ruta", role: "dimension" }, statsS()),
      eventos_leidos: role.measure("count"),
      nota: text(),
    }),
  ),

  obs__errors_list: envelope(
    dataObject(
      {
        rango: rango(),
        total: role.measure("count"),
        por_workflow: rowsMap("por_workflow", "Errores por workflow", { name: "workflow", role: "dimension" }, cell.measure("count")),
        errores: rowsArray(
          "errores",
          "Errores",
          z.looseObject({
            execution_id: text(),
            workflow: role.dimension(),
            workflow_id: role.dimension(),
            inicio: role.time(),
            fin: role.time(),
            modo: role.dimension(),
            nodo_con_error: role.dimension(),
            mensaje: text(),
          }),
        ),
        muestra: muestra({ ejecuciones_con_error_leidas: role.measure("count") }),
        nota: text(),
      },
      { record: { id: "resumen", label: "Resumen" } },
    ),
  ),

  obs__ai_runs: envelope(
    dataObject({
      rango: rango(),
      por_agente: rowsArray(
        "por_agente",
        "Por agente",
        z.looseObject({
          agente: role.dimension(),
          workflow_id: role.dimension(),
          corridas: role.measure("count"),
          exitosas: role.measure("count"),
          fallidas: role.measure("count"),
          duracion: statsS().nullable().optional(),
          usaron_modelo_de_respaldo: role.measure("count"),
          tasa_respaldo_pct: role.measure("pct"),
          // Mapa anidado: clave = texto del error (puede ser largo; no es PII).
          errores_modelo_principal: rowsMap("errores_modelo_principal", "Errores del modelo principal", { name: "error", role: "dimension" }, cell.measure("count")),
          ultimas: rowsArray(
            "ultimas",
            "Últimas corridas",
            z.looseObject({
              execution_id: text(),
              inicio: role.time(),
              estado: role.dimension(),
              duracion_ms: role.measure("ms"),
              uso_respaldo: role.dimension({ base: "boolean" }),
              error_modelo_principal: text(),
            }),
          ),
          muestra: muestra({ corridas_leidas: role.measure("count") }),
          error: text(),
        }),
      ),
      nota: text(),
    }),
  ),
};
```

`MCP/src/contracts/crm.ts`:

```ts
import { z } from "zod/v4";
import { cell, dataObject, envelope, flag, role, rowsMap, text } from "../outputContracts.js";

export const crmContracts = {
  crm__pipeline_stats: envelope(
    dataObject(
      {
        total_deals_en_pagina: role.measure("count"),
        monto_total: role.measure("mxn"),
        moneda_detectada: role.dimension(),
        deals_por_moneda: rowsMap("deals_por_moneda", "Deals por moneda", { name: "moneda", role: "dimension" }, cell.measure("count")),
        alerta_moneda_mixta: text(), // solo aparece si hay mezcla
        // Claves = ids numéricos de HubSpot mezclados con nombres internos (closedwon...).
        por_etapa: rowsMap("por_etapa", "Por etapa", { name: "etapa", role: "dimension" }, z.looseObject({ count: role.measure("count"), monto: role.measure("mxn") })),
        pagina_completa: flag.partialWhenFalse(), // agrega solo la 1.ª página (100 deals)
        nota: text(),
      },
      { record: { id: "resumen", label: "Resumen" } },
    ),
  ),
};
```

`MCP/src/contracts/conversations.ts`:

```ts
import { z } from "zod/v4";
import { dataObject, envelope, role, rowsArray, text } from "../outputContracts.js";
import { sessionRow } from "./shared.js";

export const conversationsContracts = {
  conversations__intents_distribution: envelope(
    dataObject({
      items: rowsArray(
        "items",
        "Intenciones",
        z.looseObject({
          intencion: role.dimension(), // puede venir null → "Sin dato"
          // Con group_by, `periodo` sale de $dateTrunc en UTC convertido a ISO CDMX ("...T18:00:00-06:00"
          // del día anterior). Sin group_by es null. Grano desconocido estáticamente → sin x-grain.
          periodo: role.time({ tz: "utc" }),
          count: role.measure("count"),
        }),
      ),
      total: role.measure("count"),
      group_by: text(),
    }),
  ),

  conversations__sessions_active: envelope(
    dataObject(
      {
        items: rowsArray("items", "Sesiones activas", sessionRow()),
        total: role.measure("count"),
        ventana_horas: role.measure("h", { agg: "max" }),
      },
      { record: { id: "resumen", label: "Resumen" } },
    ),
  ),
};
```

`MCP/src/contracts/handoff.ts`:

```ts
import { dataObject, envelope, role, text } from "../outputContracts.js";

export const handoffContracts = {
  handoff__handoffs_response_time: envelope(
    dataObject(
      {
        tareas_analizadas: role.measure("count"),
        tareas_sin_fecha_completado: role.measure("count"),
        tiempo_respuesta_promedio_ms: role.measure("ms"),
        tiempo_respuesta_promedio_horas: role.measure("h"),
        metodo: text(),
      },
      { record: { id: "resumen", label: "Resumen" } },
    ),
  ),
};
```

`MCP/src/contracts/delivery.ts`:

```ts
import { z } from "zod/v4";
import { cell, dataObject, envelope, flag, pii, role, rowsArray, rowsMap, text } from "../outputContracts.js";
import { rango } from "./shared.js";

export const deliveryContracts = {
  delivery__deliveries_list: envelope(
    dataObject(
      {
        rango: rango(),
        total: role.measure("count"),
        sesiones: role.measure("count"),
        por_accion: rowsMap("por_accion", "Por acción", { name: "accion", role: "dimension" }, cell.measure("count")),
        por_desenlace: rowsMap("por_desenlace", "Por desenlace", { name: "desenlace", role: "dimension" }, cell.measure("count")),
        entregas: rowsArray(
          "entregas",
          "Entregas",
          z.looseObject({
            timestamp: role.time(),
            session_id: role.dimension({ pii: true }),
            telefono: pii(),
            accion: role.dimension(),
            desenlace: role.dimension(),
            respuesta: pii(), // texto del bot al cliente
          }),
        ),
        truncado: flag.partial(), // máx 200 filas
        nota: text(),
      },
      { record: { id: "resumen", label: "Resumen" } },
    ),
  ),
};
```

### 2.6 `MCP/src/contracts/index.ts`

```ts
import type { z } from "zod/v4";
import { opaqueEnvelope } from "../outputContracts.js";
import { conversationsContracts } from "./conversations.js";
import { crmContracts } from "./crm.js";
import { deliveryContracts } from "./delivery.js";
import { handoffContracts } from "./handoff.js";
import { obsContracts } from "./obs.js";

/** Tools de LECTURA con contrato declarado. Una tool nueva con contrato acá aparece sola en el constructor. */
export const OUTPUT_CONTRACTS: Readonly<Record<string, z.ZodType>> = {
  ...conversationsContracts,
  ...crmContracts,
  ...deliveryContracts,
  ...handoffContracts,
  ...obsContracts,
};

/**
 * Lecturas SIN contrato, con motivo. Exhaustividad: toda tool de READ_ONLY_TOOLS está en
 * OUTPUT_CONTRACTS xor acá (contracts.test.ts). Las escrituras no se listan: son opacas implícitas.
 * Motivos: "stub" (n8n devuelve {mensaje,motivo_bloqueo}), "txt" (catálogo/texto sin gráfico),
 * "reg" (registro único que requiere id), "pendiente-L6" (se contrata en L6).
 */
export const OPAQUE_TOOLS: ReadonlyMap<string, "stub" | "txt" | "reg" | "pendiente-L6"> = new Map([
  ["conversations__sessions_list", "pendiente-L6"],
  ["conversations__sessions_get", "reg"],
  ["conversations__sessions_timeline", "reg"],
  ["conversations__sessions_history", "reg"],
  ["conversations__sessions_state", "reg"],
  ["conversations__intents_classifications", "pendiente-L6"],
  ["conversations__intents_misroutes", "pendiente-L6"],
  ["conversations__intents_classify", "stub"],
  ["handoff__handoffs_list", "pendiente-L6"],
  ["handoff__handoffs_get", "reg"],
  ["handoff__handoffs_stats", "pendiente-L6"],
  ["handoff__handoffs_sentiment_trend", "pendiente-L6"],
  ["handoff__handoffs_error_rate", "pendiente-L6"],
  // ... completar con TODAS las lecturas restantes de readOnlyOps.ts (el test lo exige).
  // STUB: plates__* (5), vehicles__* (4), delivery__quotes_get, delivery__quotes_pdf, delivery__emails_list,
  //       obs__metrics_conversion, jobs__jobs_get, jobs__jobs_list → "stub".
  // TXT: intake__catalog_services*, crm__owners_list, faq__faq_search, confluence__*, jira__projects_list,
  //      jira__project_statuses, jira__issue_get → "txt".
]);

const cache = new Map<string, z.ZodType>();

/** Schema que se registra para `toolName`: contrato si existe, si no envelope opaco. */
export function outputSchemaFor(toolName: string): z.ZodType {
  const contract = OUTPUT_CONTRACTS[toolName];
  if (contract) return contract;
  let opaque = cache.get(toolName);
  if (!opaque) cache.set(toolName, (opaque = opaqueEnvelope()));
  return opaque;
}
```

> En `OPAQUE_TOOLS` el implementador DEBE listar explícitamente TODAS las lecturas no contratadas: hoy `READ_ONLY_TOOLS` tiene 81 nombres → 81 − 10 contratadas = 71 entradas (contar contra el archivo real, no contra live-shapes, que reporta 82 en producción). El test de exhaustividad falla si falta o sobra una.

### 2.7 `MCP/src/registerTools.ts` (código final)

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { outputSchemaFor } from "./contracts/index.js";
import { callN8n, type N8nResponse } from "./n8nClient.js";
import { opsCatalog } from "./opsCatalog.js";
import { isReadOnlyTool } from "./readOnlyOps.js";
import { toolNameFor } from "./toolName.js";

export type CallN8n = (domain: string, op: string, params: Record<string, unknown>) => Promise<N8nResponse>;

/**
 * content[0].text sigue llevando el envelope pretty-printed (dashboard viejo y chat IA).
 * structuredContent es el MISMO envelope, ya JSON-limpio (sin claves undefined), para que
 * texto y objeto sean idénticos byte a byte una vez parseados.
 */
export function toCallToolResult(result: N8nResponse) {
  const text = JSON.stringify(result, null, 2);
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: JSON.parse(text) as Record<string, unknown>,
    isError: !result.ok,
  };
}

/**
 * Registra una tool por op del catálogo con registerTool (server.tool está deprecado y no
 * acepta outputSchema). `call` se inyecta solo en tests; en producción es callN8n.
 */
export function registerTools(server: McpServer, call: CallN8n = callN8n): void {
  for (const domain of opsCatalog) {
    for (const opDef of domain.ops) {
      const toolName = toolNameFor(domain.name, opDef.op);
      const description = opDef.async
        ? `${opDef.description}\n\n⚠️ Operación asíncrona: si la respuesta trae "job_id", consultar jobs__jobs_get con ese id hasta que el status sea "done" o "error".`
        : opDef.description;
      const config = {
        description,
        outputSchema: outputSchemaFor(toolName),
        annotations: { readOnlyHint: isReadOnlyTool(toolName) },
      };
      const handle = async (args: Record<string, unknown>) => toCallToolResult(await call(domain.name, opDef.op, args));

      // Con inputSchema el callback recibe (args, extra); sin inputSchema recibe (extra). Se conserva la rama.
      if (Object.keys(opDef.params).length > 0) {
        server.registerTool(toolName, { ...config, inputSchema: opDef.params }, (args) => handle(args as Record<string, unknown>));
      } else {
        server.registerTool(toolName, config, () => handle({}));
      }
    }
  }
}
```

Puntos finos:
- `inputSchema` es raw shape **zod v3** (`opsCatalog`) y `outputSchema` es objeto **zod v4**: el SDK los normaliza por separado (verificado en exploración §2.2). No convertir `opsCatalog` a v4.
- Errores (`ok:false`) salen con `isError:true` y el SDK NO valida el schema en ese caso.
- `index.ts`/`httpServer.ts` siguen llamando `registerTools(server)` sin cambios.

### 2.8 `MCP/src/registerTools.test.ts` (reescrito)

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { opsCatalog } from "./opsCatalog.js";

process.env.N8N_BASE_URL ??= "http://127.0.0.1:1";
process.env.N8N_MCP_KEY ??= "test-key";
const { registerTools, toCallToolResult } = await import("./registerTools.js");

type Config = { description?: string; inputSchema?: unknown; outputSchema?: unknown; annotations?: { readOnlyHint?: boolean } };
type Registered = { config: Config; cb: (...a: unknown[]) => Promise<unknown> };

function collect(call = async () => ({ ok: true, data: {}, trace_id: "t" })) {
  const tools = new Map<string, Registered>();
  const fake = { registerTool: (name: string, config: Config, cb: Registered["cb"]) => void tools.set(name, { config, cb }) };
  registerTools(fake as never, call as never);
  return tools;
}

test("registra una tool por op con registerTool, annotations y outputSchema", () => {
  const tools = collect();
  assert.equal(tools.size, opsCatalog.reduce((n, d) => n + d.ops.length, 0));
  for (const [name, { config }] of tools) {
    assert.equal(typeof config.annotations?.readOnlyHint, "boolean", name);
    assert.ok(config.outputSchema, `${name} sin outputSchema`);
  }
});

test("lecturas readOnlyHint=true, escrituras false", () => {
  const tools = collect();
  assert.equal(tools.get("crm__contacts_by_email")!.config.annotations!.readOnlyHint, true);
  assert.equal(tools.get("crm__contacts_note_create")!.config.annotations!.readOnlyHint, false);
});

test("el handler devuelve structuredContent idéntico al texto y isError según ok", async () => {
  const tools = collect(async () => ({ ok: true, data: { sesiones: 3 }, trace_id: "t1", took_ms: 5 }));
  const res = (await tools.get("obs__metrics_funnel")!.cb({}, {})) as ReturnType<typeof toCallToolResult>;
  assert.deepEqual(res.structuredContent, JSON.parse(res.content[0].text));
  assert.equal(res.isError, false);
});

test("toCallToolResult: ok:false → isError y sin claves undefined", () => {
  const r = toCallToolResult({ ok: false, error: "boom", trace_id: "t", took_ms: undefined });
  assert.equal(r.isError, true);
  assert.equal("took_ms" in r.structuredContent, false);
});
```

Nota: una tool sin params (`obs__metrics_funnel` puede tener `from/to`; si su `cb` es `(args, extra)` o `(extra)` da igual porque el test pasa `({}, {})`).

### 2.9 `MCP/src/outputContracts.test.ts` (PRIMER TEST ROJO de todo el cambio)

Objetivo: probar en runtime lo que la exploración solo verificó leyendo fuente: zod/v4 `.meta()` llega a `tools/list` y `structuredContent` pasa la validación del servidor **y del cliente** (el `Client` llama `listTools()` antes, así cachea validadores y también valida).

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CONTRACT_FIXTURES, EDGE_DATA } from "./contracts/fixtures.js";

process.env.N8N_BASE_URL ??= "http://127.0.0.1:1";
process.env.N8N_MCP_KEY ??= "test-key";
const { registerTools } = await import("./registerTools.js");

type Json = Record<string, unknown>;
let nextData: unknown = {};

async function connect() {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerTools(server, async () => ({ ok: true, data: nextData, trace_id: "t-1", took_ms: 1 }));
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientT);
  return { client, close: async () => (await client.close(), await server.close()) };
}

/** x-* de un nodo, mirando también la rama no-null de anyOf. */
function xOf(node: Json): Json {
  const branch = Array.isArray(node.anyOf) ? ((node.anyOf as Json[]).find((b) => b.type !== "null") ?? {}) : {};
  return { ...branch, ...node };
}

test("tools/list expone outputSchema con x-rows/x-key/x-role (zod v4 .meta)", async () => {
  const { client, close } = await connect();
  const { tools } = await client.listTools();
  const t = tools.find((x) => x.name === "obs__metrics_handoff_rate")!;
  const data = xOf((t.outputSchema as Json & { properties: Json }).properties.data as Json) as Json & { properties: Json };
  const porDia = xOf(data.properties.por_dia as Json);
  assert.deepEqual(porDia["x-rows"], { id: "por_dia", label: "Por día", kind: "map" });
  assert.equal((porDia["x-key"] as Json).role, "time");
  const tasa = xOf(data.properties.tasa_derivacion_pct as Json);
  assert.equal(tasa["x-role"], "measure");
  assert.equal(tasa["x-unit"], "pct");
  assert.equal(tasa["x-additive"], false);
  await close();
});

test("tools/call devuelve structuredContent = envelope y valida en cliente y servidor", async () => {
  const { client, close } = await connect();
  await client.listTools(); // cachea validadores del cliente
  nextData = CONTRACT_FIXTURES.obs__metrics_handoff_rate[0];
  const res = await client.callTool({ name: "obs__metrics_handoff_rate", arguments: {} });
  assert.equal(res.isError, false);
  const text = (res.content as { type: string; text: string }[])[0].text;
  assert.deepEqual(res.structuredContent, JSON.parse(text));
  await close();
});

for (const [label, data] of Object.entries(EDGE_DATA)) {
  test(`un ${label} con ok:true sigue saliendo sin isError en una tool contratada`, async () => {
    const { client, close } = await connect();
    await client.listTools();
    nextData = data;
    const res = await client.callTool({ name: "crm__pipeline_stats", arguments: {} });
    assert.equal(res.isError, false, JSON.stringify(res.content));
    await close();
  });
}
```

`EDGE_DATA` (en `contracts/fixtures.ts`): `{ stub: {mensaje:"TODO: ...", params_recibidos:{}, motivo_bloqueo:"..."}, vacio: {}, errorEmbebido: {items:[], total:0, error:"x"}, noEncontrado: {found:false} }`.

Si el primer test falla porque `x-*` no aparece, la hipótesis de la exploración cae: **parar y avisar** (no inventar workaround con `_meta` sin consultar).

### 2.10 `MCP/src/contracts/contracts.test.ts`

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod/v4";
import { opsCatalog } from "../opsCatalog.js";
import { READ_ONLY_TOOLS, KNOWN_WRITE_TOOLS } from "../readOnlyOps.js";
import { toolNameFor } from "../toolName.js";
import { UNITS } from "../outputContracts.js";
import { CONTRACT_FIXTURES, EDGE_DATA } from "./fixtures.js";
import { OPAQUE_TOOLS, OUTPUT_CONTRACTS } from "./index.js";

type Json = Record<string, unknown>;
const allTools = new Set(opsCatalog.flatMap((d) => d.ops.map((o) => toolNameFor(d.name, o.op))));
const jsonOf = (s: z.ZodType) => z.toJSONSchema(s, { target: "draft-7", io: "output" }) as Json;
const envelopeOk = (data: unknown) => ({ ok: true, data, trace_id: "t" });

function* walk(node: unknown, path = "$"): Generator<[string, Json]> {
  if (typeof node !== "object" || node === null) return;
  if (Array.isArray(node)) { for (const [i, n] of node.entries()) yield* walk(n, `${path}[${i}]`); return; }
  yield [path, node as Json];
  for (const [k, v] of Object.entries(node)) yield* walk(v, `${path}.${k}`);
}

test("toda lectura está contratada xor listada como opaca", () => {
  for (const name of READ_ONLY_TOOLS) {
    const c = name in OUTPUT_CONTRACTS, o = OPAQUE_TOOLS.has(name);
    assert.ok(c !== o, `${name}: debe estar en OUTPUT_CONTRACTS o en OPAQUE_TOOLS (no en ambas ni en ninguna)`);
  }
});

test("los contratos y opacas solo referencian lecturas existentes", () => {
  for (const name of [...Object.keys(OUTPUT_CONTRACTS), ...OPAQUE_TOOLS.keys()]) {
    assert.ok(allTools.has(name), `${name} no existe en opsCatalog`);
    assert.ok(!KNOWN_WRITE_TOOLS.has(name), `${name} es escritura`);
  }
});

test("ningún JSON Schema de contrato emite additionalProperties:false", () => {
  for (const [name, s] of Object.entries(OUTPUT_CONTRACTS))
    for (const [p, n] of walk(jsonOf(s))) assert.notEqual(n.additionalProperties, false, `${name} ${p}`);
});

test("anotaciones válidas: x-role, x-unit, x-rows únicos, x-key en mapas", () => {
  for (const [name, s] of Object.entries(OUTPUT_CONTRACTS)) {
    const ids = new Set<string>();
    let rowSets = 0;
    for (const [p, n] of walk(jsonOf(s))) {
      if ("x-role" in n) assert.ok(["time", "dimension", "measure"].includes(n["x-role"] as string), `${name} ${p}`);
      if (n["x-role"] === "measure") assert.ok((UNITS as readonly string[]).includes(n["x-unit"] as string), `${name} ${p} x-unit`);
      const rows = n["x-rows"] as { id: string; kind: string } | undefined;
      if (rows) {
        rowSets++;
        assert.ok(!ids.has(rows.id), `${name}: x-rows.id duplicado ${rows.id}`);
        ids.add(rows.id);
        if (rows.kind === "map") assert.ok(n["x-key"], `${name} ${p}: mapa sin x-key`);
      }
    }
    assert.ok(rowSets > 0, `${name} no declara ningún x-rows`);
  }
});

test("cada contrato tiene al menos un fixture y todos validan", () => {
  for (const [name, s] of Object.entries(OUTPUT_CONTRACTS)) {
    const fx = CONTRACT_FIXTURES[name];
    assert.ok(fx?.length, `${name} sin fixtures`);
    for (const [i, data] of fx.entries()) {
      const r = s.safeParse(envelopeOk(data));
      assert.ok(r.success, `${name}#${i}: ${r.success ? "" : r.error.message}`);
    }
  }
});

test("STUB, {}, {error} y {found:false} validan en TODOS los contratos", () => {
  for (const [name, s] of Object.entries(OUTPUT_CONTRACTS))
    for (const [label, data] of Object.entries(EDGE_DATA)) assert.ok(s.safeParse(envelopeOk(data)).success, `${name} ${label}`);
});

test("una forma claramente rota NO valida (el contrato no es z.any)", () => {
  // por_dia debe ser objeto: un string rompe. Garantiza que los schemas siguen describiendo algo.
  const r = OUTPUT_CONTRACTS.obs__metrics_handoff_rate.safeParse(envelopeOk({ por_dia: "x" }));
  assert.equal(r.success, false);
});
```

### 2.11 `MCP/src/contracts/fixtures.ts` (forma; sin PII)

```ts
/** Formas reales de live-shapes.md (2026-10-02) con valores SINTÉTICOS. Fechas ya en CDMX. */
export const CONTRACT_FIXTURES: Record<string, unknown[]> = {
  obs__metrics_handoff_rate: [
    {
      rango: { desde: "2026-09-25T00:00:00-06:00", hasta: "2026-10-02T00:00:00-06:00", por_defecto: false },
      sesiones: 120, derivadas_a_humano: 30, tasa_derivacion_pct: 25, con_propuesta: 12,
      por_intencion_inicial: { SERVICIO: { sesiones: 80, derivadas: 20, tasa_pct: 25 }, FAQ: { sesiones: 40, derivadas: 10, tasa_pct: 25.0 } },
      por_dia: { "2026-10-01": { sesiones: 20, derivadas: 5, tasa_pct: 25 }, "2026-09-29": { sesiones: 10, derivadas: 1, tasa_pct: 10 } }, // desordenado a propósito
      motivos_de_derivacion: { DECISION_DEL_BOT: 30 },
      nota: "sintético",
    },
  ],
  crm__pipeline_stats: [
    {
      total_deals_en_pagina: 3, monto_total: 30000.5, moneda_detectada: "MXN", deals_por_moneda: { MXN: 3 },
      por_etapa: { "123456": { count: 1, monto: 10000 }, closedwon: { count: 2, monto: 20000.5 } },
      pagina_completa: true, nota: null,
    },
  ],
  conversations__intents_distribution: [
    { items: [{ intencion: "SERVICIO", periodo: null, count: 10 }, { intencion: null, periodo: null, count: 2 }], total: 12, group_by: null },
  ],
  // ... una entrada por cada una de las 10 tools de L1, copiando la forma de live-shapes.md.
  // sessions_active: items con telefono "+520000000001", session_id "sesion-0001", sla "SLA_BREACHED", etc.
  // deliveries_list: entregas[].respuesta = "respuesta sintética".
};

export const EDGE_DATA: Record<string, unknown> = {
  stub: { mensaje: "TODO: implementar la op real", params_recibidos: {}, motivo_bloqueo: "sintético" },
  vacio: {},
  errorEmbebido: { items: [], total: 0, error: "fallo sintético" },
  noEncontrado: { found: false },
};
```

### 2.12 `MCP/mock/fixtures.ts`

Alinear las 10 tools a la forma real reutilizando los fixtures de contrato (el mock NO está en `tsconfig`, puede importar de `../src`):

```ts
import { CONTRACT_FIXTURES } from "../src/contracts/fixtures.js";
import { opsCatalog } from "../src/opsCatalog.js";
import { toolNameFor } from "../src/toolName.js";

// "obs__metrics_handoff_rate" → "obs.metrics.handoff_rate" (se busca en el catálogo: el nombre no es reversible).
function liveFixtures(): Record<string, (p: Record<string, unknown>) => unknown> {
  const out: Record<string, (p: Record<string, unknown>) => unknown> = {};
  for (const d of opsCatalog)
    for (const o of d.ops) {
      const fx = CONTRACT_FIXTURES[toolNameFor(d.name, o.op)];
      if (fx?.length) out[`${d.name}.${o.op}`] = () => structuredClone(fx[0]);
    }
  return out;
}

export const fixtures: Record<string, (params: Record<string, unknown>) => unknown> = {
  // ...entradas actuales (se mantienen para las demás ops)...
  ...liveFixtures(), // AL FINAL: pisa las formas viejas divergentes de las 10 tools contratadas
};
```

### 2.13 `MCP/package.json`

```json
"test": "tsx --test src/opsCatalog.test.ts src/httpAuth.test.ts src/version.test.ts src/readOnlyOps.test.ts src/registerTools.test.ts src/outputContracts.test.ts src/contracts/contracts.test.ts",
"@modelcontextprotocol/sdk": "^1.30.0"
```
(`zod` se queda en `^3.23.8`: 3.25.76 instalado ya trae `zod/v4`. No subir dependencias.)

---

## 3. DASH server

### 3.1 Archivos

| Ruta | Acción | Qué |
|---|---|---|
| `server/src/tools.ts` | Modificar | `outputSchema?` en `McpTool`/`ToolInfo`; `parseToolResult` prefiere `structuredContent` |
| `server/src/tools.test.ts` | Modificar | +4 tests |
| `server/src/toolService.ts` | Modificar | Caché/dedupe de lecturas (TTL 30 s, máx 200 entradas) |
| `server/src/toolService.test.ts` | Modificar | +4 tests |
| `server/src/boardSchema.ts` | Crear | zod (v3, igual que `app.ts`) + tipos `Board*`; sin imports de `node:*` |
| `server/src/boardSchema.test.ts` | Crear | límites, alias únicos, args grandes |
| `server/src/boardStore.ts` | Crear | `BoardStore`, `createBoardStore`, `filePersistence`, `memoryPersistence`, `Mutex`, `withRetry` |
| `server/src/boardStore.test.ts` | Crear | CRUD, versión, atomicidad, `.bak`, corrupto, mutex |
| `server/src/boardsRoutes.test.ts` | Crear | rutas `/api/boards*` con `app.request` |
| `server/src/app.ts` | Modificar | `boards: BoardStore` en `AppDeps`; rutas |
| `server/src/app.test.ts` | Modificar | `setup()` pasa `boards: createBoardStore(memoryPersistence())` |
| `server/src/config.ts` / `config.test.ts` | Modificar | `dataDir` |
| `server/src/index.ts` | Modificar | cablear `createBoardStore(filePersistence(resolve(config.dataDir)))` |
| `server/src/mcpGateway.integration.test.ts` | Modificar | +1 test de contrato cruzado (ver §6) |
| `package.json` | Modificar | SDK `^1.31.0`; `recharts ~2.15.4` (L5) |
| `.gitignore` | Modificar | `data/` |
| `env.example`, `README.md` | Modificar | `DASHBOARD_DATA_DIR` (default `./data`, volumen persistente en prod) |

### 3.2 `server/src/tools.ts`

```ts
export type ToolInfo = {
  name: string;
  domain: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** JSON Schema del envelope con anotaciones x-* (contrato del MCP). Ausente con un MCP viejo. */
  outputSchema?: Record<string, unknown>;
  readOnly: boolean;
  async: boolean;
};

type McpTool = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean };
};

export function toToolInfo(tool: McpTool): ToolInfo {
  const description = tool.description ?? "";
  return {
    name: tool.name,
    domain: tool.name.includes("__") ? tool.name.split("__")[0] : "otros",
    description,
    inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    readOnly: tool.annotations?.readOnlyHint === true,
    async: description.includes(ASYNC_MARKER),
  };
}

type McpCallResult = { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean };

const isEnvelope = (v: unknown): v is ToolResult =>
  typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as { ok?: unknown }).ok === "boolean";

/** Prefiere structuredContent (MCP nuevo); si no hay o no es un envelope, cae al texto (MCP viejo). */
export function parseToolResult(res: McpCallResult): ToolResult {
  if (isEnvelope(res.structuredContent)) {
    return res.isError ? { ...res.structuredContent, ok: false } : res.structuredContent;
  }
  const text = res.content?.find((c) => c.type === "text")?.text;
  if (text === undefined) return { ok: false, error: "Respuesta vacía del MCP" };
  try {
    const body = JSON.parse(text) as ToolResult;
    return res.isError ? { ...body, ok: false } : body;
  } catch {
    return { ok: false, error: text };
  }
}
```

Ojo: cuando el SDK del MCP rechaza la salida (`Output validation error`), devuelve `isError:true` con texto plano SIN `structuredContent` → cae al camino de texto → `{ok:false, error:"Output validation error..."}`. Correcto.

### 3.3 `server/src/toolService.ts` (caché de lecturas)

```ts
import { hashArgs, toPublic, type ApprovalStore, type Args, type PendingApproval, type PublicApproval } from "./approvals.js";

type Deps<C> = {
  gateway: McpGateway;
  approvals: ApprovalStore<C>;
  now?: () => number;
  catalogTtlMs?: number;
  /** TTL de la caché de lecturas idénticas (tool + hash(args)). 0 la desactiva. Default 30 s. */
  readCacheTtlMs?: number;
};

const READ_CACHE_MAX = 200;

export class ToolService<C = unknown> {
  private cache: CatalogSnapshot | null = null;
  private reads = new Map<string, { at: number; promise: Promise<ToolResult> }>();

  // ... getCatalog/find/requestApproval sin cambios ...

  async call(name: string, args: Args): Promise<GuardedCall> {
    const snapshot = await this.getCatalog();
    const info = snapshot.tools.find((t) => t.name === name);
    if (!info) return { status: "unknown_tool", error: `Tool desconocida: ${name}` };
    if (snapshot.stale || !info.readOnly) return { status: "approval_required", approval: this.requestApproval(name, args) };
    return { status: "ok", result: await this.cachedRead(name, args) };
  }

  /** Dedupe en vuelo + TTL corto. Nunca cachea ok:false (un error transitorio no se pega). */
  private cachedRead(name: string, args: Args): Promise<ToolResult> {
    const ttl = this.deps.readCacheTtlMs ?? 30_000;
    if (ttl <= 0) return this.deps.gateway.callTool(name, args);
    const key = `${name}:${hashArgs(args)}`;
    const hit = this.reads.get(key);
    if (hit && this.now() - hit.at < ttl) return hit.promise;
    const promise = this.deps.gateway.callTool(name, args).then((r) => {
      if (!r.ok) this.reads.delete(key);
      return r;
    });
    this.reads.set(key, { at: this.now(), promise });
    while (this.reads.size > READ_CACHE_MAX) this.reads.delete(this.reads.keys().next().value as string);
    return promise;
  }
}
```

- `claimAndRun` (escrituras aprobadas) NO usa caché.
- La caché también afecta al chat IA (mismo `call`): aceptable con 30 s; documentarlo en el JSDoc.
- `callTool` del gateway nunca rechaza (devuelve `ok:false`), así que no hace falta `.catch`.

### 3.4 `server/src/boardSchema.ts` (contrato del JSON de tableros)

```ts
import { z } from "zod";

export const LIMITS = {
  boards: 100,
  widgetsPerBoard: 50,
  sourcesPerWidget: 6,
  measuresPerSource: 8,
  argsJsonChars: 4_000,
} as const;

const idRe = /^[a-z]_[a-z0-9]{6,32}$/; // "b_1a2b3c4d", "w_9f8e7d6c"
const label = (max = 120) => z.string().trim().min(1).max(max);
const columnRef = z.string().min(1).max(200); // clave punteada de ColumnInfo ("tasa_pct", "respuesta_por_mensaje.p50_s")

export const aggSchema = z.enum(["sum", "avg", "min", "max", "count", "count_distinct"]);
export const grainSchema = z.enum(["hour", "day", "week"]);

export const measureSpecSchema = z.object({
  column: columnRef, // "*" solo con agg "count" (contar filas)
  agg: aggSchema,
  label: label().optional(),
});

export const sourceSpecSchema = z.object({
  alias: z.string().regex(/^[a-z][a-z0-9_]{0,15}$/),
  label: label(60).optional(),
  tool: z.string().regex(/^[a-z0-9]+__[a-z0-9_]+$/),
  /** Args fijos (sin from/to: los inyecta el rango del widget). */
  args: z
    .record(z.unknown())
    .default({})
    .refine((a) => JSON.stringify(a).length <= LIMITS.argsJsonChars, "args demasiado grandes")
    .refine((a) => !("from" in a) && !("to" in a), "from/to no se guardan: los pone el rango del widget"),
  /** Ruta derivada de x-rows: "data.por_dia", "data.por_agente[].ultimas", "data" (record). */
  rowSet: z.string().min(4).max(200).startsWith("data"),
  timeColumn: columnRef.optional(),      // requerido si join.kind === "time"
  dimensionColumn: columnRef.optional(), // requerido si join.kind === "dimension"
  measures: z.array(measureSpecSchema).min(1).max(LIMITS.measuresPerSource),
});

export const joinSpecSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("time"), grain: grainSchema }),
  z.object({ kind: z.literal("dimension") }),
  z.object({ kind: z.literal("measure") }), // despivotado de records de escalares
]);

export const chartSpecSchema = z.object({
  type: z.enum(["bar", "line", "pie", "table"]),
  stacked: z.boolean().optional(),
  topN: z.number().int().min(3).max(20).optional(),
});

export const rangeSpecSchema = z.object({ kind: z.literal("relative"), days: z.number().int().min(1).max(90) });

export const widgetSchema = z
  .object({
    id: z.string().regex(idRe),
    title: label(),
    chart: chartSpecSchema,
    range: rangeSpecSchema,
    join: joinSpecSchema,
    sources: z.array(sourceSpecSchema).min(1).max(LIMITS.sourcesPerWidget),
  })
  .superRefine((w, ctx) => {
    const aliases = new Set<string>();
    w.sources.forEach((s, i) => {
      if (aliases.has(s.alias)) ctx.addIssue({ code: "custom", path: ["sources", i, "alias"], message: "alias repetido" });
      aliases.add(s.alias);
      if (w.join.kind === "time" && !s.timeColumn) ctx.addIssue({ code: "custom", path: ["sources", i, "timeColumn"], message: "falta columna de tiempo" });
      if (w.join.kind === "dimension" && !s.dimensionColumn) ctx.addIssue({ code: "custom", path: ["sources", i, "dimensionColumn"], message: "falta columna de dimensión" });
      s.measures.forEach((m, j) => {
        if (m.column === "*" && m.agg !== "count") ctx.addIssue({ code: "custom", path: ["sources", i, "measures", j], message: '"*" solo con count' });
      });
    });
  });

export const boardInputSchema = z.object({
  name: label(),
  widgets: z.array(widgetSchema).max(LIMITS.widgetsPerBoard).default([]),
});

export const boardSchema = boardInputSchema.extend({
  id: z.string().regex(idRe),
  version: z.number().int().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const putBoardBodySchema = z.object({ baseVersion: z.number().int().min(1), board: boardInputSchema });

export const boardsFileSchema = z.object({ schemaVersion: z.literal(1), boards: z.array(boardSchema).max(LIMITS.boards) });

export type Agg = z.infer<typeof aggSchema>;
export type Grain = z.infer<typeof grainSchema>;
export type MeasureSpec = z.infer<typeof measureSpecSchema>;
export type SourceSpec = z.infer<typeof sourceSpecSchema>;
export type JoinSpec = z.infer<typeof joinSpecSchema>;
export type ChartSpec = z.infer<typeof chartSpecSchema>;
export type RangeSpec = z.infer<typeof rangeSpecSchema>;
export type BoardWidget = z.infer<typeof widgetSchema>;
export type BoardInput = z.infer<typeof boardInputSchema>;
export type Board = z.infer<typeof boardSchema>;
export type BoardsFile = z.infer<typeof boardsFileSchema>;
```

Ejemplo de `data/boards.json`:

```json
{
  "schemaVersion": 1,
  "boards": [{
    "id": "b_8f2a91c3", "name": "Operación del bot", "version": 7,
    "createdAt": "2026-10-02T15:00:00.000Z", "updatedAt": "2026-10-02T15:04:05.000Z",
    "widgets": [{
      "id": "w_91c3aa20", "title": "Derivación vs. errores por día",
      "chart": { "type": "line" }, "range": { "kind": "relative", "days": 7 },
      "join": { "kind": "time", "grain": "day" },
      "sources": [
        { "alias": "a", "label": "Derivación", "tool": "obs__metrics_handoff_rate", "args": {}, "rowSet": "data.por_dia",
          "timeColumn": "dia", "measures": [{ "column": "tasa_pct", "agg": "avg", "label": "Tasa de derivación" }] },
        { "alias": "b", "label": "Errores", "tool": "obs__errors_list", "args": {}, "rowSet": "data.errores",
          "timeColumn": "inicio", "measures": [{ "column": "*", "agg": "count", "label": "Errores" }] }
      ]
    }]
  }]
}
```

### 3.5 `server/src/boardStore.ts`

```ts
import { randomBytes } from "node:crypto";
import * as fsp from "node:fs/promises";
import { join } from "node:path";
import { boardsFileSchema, LIMITS, type Board, type BoardInput, type BoardsFile } from "./boardSchema.js";

export type CreateResult = { status: "ok"; board: Board } | { status: "limit" };
export type UpdateResult = { status: "ok"; board: Board } | { status: "not_found" } | { status: "conflict"; board: Board };
export type RemoveResult = { status: "ok" } | { status: "not_found" } | { status: "conflict"; board: Board };

export interface BoardStore {
  list(): Promise<Board[]>;
  get(id: string): Promise<Board | undefined>;
  create(input: BoardInput): Promise<CreateResult>;
  update(id: string, input: BoardInput, baseVersion: number): Promise<UpdateResult>;
  remove(id: string, baseVersion: number): Promise<RemoveResult>;
}

export interface Persistence {
  load(): Promise<BoardsFile>;
  save(file: BoardsFile): Promise<void>;
}

/** Cola de promesas: serializa TODAS las operaciones del proceso (un solo Node). */
export class Mutex {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(() => fn());
    this.tail = result.catch(() => undefined);
    return result;
  }
}

const RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

/** Windows: antivirus/indexador bloquean rename/copy un instante → reintentar con backoff. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 5, baseMs = 20): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? "";
      if (i >= attempts - 1 || !RETRY_CODES.has(code)) throw err;
      await new Promise((r) => setTimeout(r, baseMs * 2 ** i));
    }
  }
}

const EMPTY: BoardsFile = { schemaVersion: 1, boards: [] };

export type FsLike = Pick<typeof fsp, "readFile" | "writeFile" | "rename" | "copyFile" | "mkdir" | "unlink" | "access">;

/**
 * boards.json en `dir`. Escritura atómica: tmp → (copia actual a .bak) → rename.
 * Corrupto (JSON inválido o no cumple el schema): se aparta como boards.corrupt-<ts>.json y se arranca vacío.
 * NUNCA se loguea el contenido.
 */
export function filePersistence(dir: string, opts: { fs?: FsLike; log?: (msg: string) => void; now?: () => Date } = {}): Persistence {
  const fs = opts.fs ?? fsp;
  const log = opts.log ?? ((m: string) => console.warn(`[boards] ${m}`));
  const now = opts.now ?? (() => new Date());
  const target = join(dir, "boards.json");

  return {
    async load() {
      let raw: string;
      try {
        raw = await fs.readFile(target, "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return structuredClone(EMPTY);
        throw err;
      }
      try {
        const parsed = boardsFileSchema.safeParse(JSON.parse(raw));
        if (parsed.success) return parsed.data;
      } catch {
        /* JSON inválido: cae abajo */
      }
      const aside = join(dir, `boards.corrupt-${now().toISOString().replace(/[:.]/g, "-")}.json`);
      await withRetry(() => fs.rename(target, aside));
      log(`boards.json inválido; apartado como ${aside}. Se arranca vacío (restaurar desde boards.json.bak si corresponde).`);
      return structuredClone(EMPTY);
    },

    async save(file) {
      await fs.mkdir(dir, { recursive: true });
      const tmp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
      await fs.writeFile(tmp, JSON.stringify(file, null, 2), "utf8");
      try {
        const exists = await fs.access(target).then(() => true, () => false);
        if (exists) await withRetry(() => fs.copyFile(target, `${target}.bak`));
        await withRetry(() => fs.rename(tmp, target));
      } catch (err) {
        await fs.unlink(tmp).catch(() => undefined);
        throw err;
      }
    },
  };
}

export function memoryPersistence(initial: BoardsFile = EMPTY): Persistence & { saved: BoardsFile[] } {
  let state = structuredClone(initial);
  const saved: BoardsFile[] = [];
  return {
    saved,
    async load() { return structuredClone(state); },
    async save(file) { state = structuredClone(file); saved.push(structuredClone(file)); },
  };
}

const newBoardId = () => `b_${randomBytes(5).toString("hex")}`;

/**
 * Lógica de negocio sobre una Persistence. Carga perezosa en la 1.ª operación. Cada mutación
 * trabaja sobre una COPIA y solo la adopta si save() tuvo éxito (si falla el disco, la memoria
 * no queda adelantada al archivo).
 */
export function createBoardStore(persistence: Persistence, opts: { now?: () => Date; newId?: () => string } = {}): BoardStore {
  const mutex = new Mutex();
  const now = opts.now ?? (() => new Date());
  const newId = opts.newId ?? newBoardId;
  let state: BoardsFile | null = null;

  const current = async () => (state ??= await persistence.load());
  const commit = async (next: BoardsFile) => {
    await persistence.save(next);
    state = next;
  };

  return {
    list: () => mutex.run(async () => structuredClone((await current()).boards)),
    get: (id) => mutex.run(async () => structuredClone((await current()).boards.find((b) => b.id === id))),

    create: (input) =>
      mutex.run(async () => {
        const file = structuredClone(await current());
        if (file.boards.length >= LIMITS.boards) return { status: "limit" as const };
        const at = now().toISOString();
        const board: Board = { ...input, id: newId(), version: 1, createdAt: at, updatedAt: at };
        file.boards.push(board);
        await commit(file);
        return { status: "ok" as const, board: structuredClone(board) };
      }),

    update: (id, input, baseVersion) =>
      mutex.run(async () => {
        const file = structuredClone(await current());
        const i = file.boards.findIndex((b) => b.id === id);
        if (i < 0) return { status: "not_found" as const };
        const prev = file.boards[i];
        if (prev.version !== baseVersion) return { status: "conflict" as const, board: prev };
        const board: Board = { ...prev, ...input, version: prev.version + 1, updatedAt: now().toISOString() };
        file.boards[i] = board;
        await commit(file);
        return { status: "ok" as const, board: structuredClone(board) };
      }),

    remove: (id, baseVersion) =>
      mutex.run(async () => {
        const file = structuredClone(await current());
        const prev = file.boards.find((b) => b.id === id);
        if (!prev) return { status: "not_found" as const };
        if (prev.version !== baseVersion) return { status: "conflict" as const, board: prev };
        file.boards = file.boards.filter((b) => b.id !== id);
        await commit(file);
        return { status: "ok" as const };
      }),
  };
}
```

### 3.6 Rutas en `server/src/app.ts`

```ts
import { boardInputSchema, putBoardBodySchema, type BoardInput } from "./boardSchema.js";
import type { BoardStore } from "./boardStore.js";

type AppDeps = { /* ...lo existente... */ boards: BoardStore };

// dentro de createApp, DESPUÉS del middleware de auth (heredan Bearer):
const firstIssue = (e: z.ZodError) => {
  const i = e.issues[0];
  return i ? `${i.path.join(".") || "(raíz)"}: ${i.message}` : "cuerpo inválido";
};

/** Tools inexistentes o de escritura. Si el MCP no responde, no bloquea (se re-valida al ejecutar). */
const invalidTools = async (input: BoardInput): Promise<string[]> => {
  let tools: ToolInfo[];
  try {
    tools = (await deps.tools.getCatalog()).tools;
  } catch {
    return [];
  }
  const byName = new Map(tools.map((t) => [t.name, t]));
  const bad = new Set<string>();
  for (const w of input.widgets) for (const s of w.sources) if (!byName.get(s.tool)?.readOnly) bad.add(s.tool);
  return [...bad];
};

const storeError = (c: Context, err: unknown) => {
  console.error("[boards] error de almacenamiento:", err instanceof Error ? err.message : String(err));
  return c.json({ error: "storage_error" }, 500);
};

app.get("/api/boards", async (c) => {
  try { return c.json({ boards: await deps.boards.list() }); } catch (err) { return storeError(c, err); }
});

app.post("/api/boards", async (c) => {
  const body = boardInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_body", message: firstIssue(body.error) }, 400);
  const bad = await invalidTools(body.data);
  if (bad.length) return c.json({ error: "invalid_tool", message: `Tools inexistentes o de escritura: ${bad.join(", ")}` }, 400);
  try {
    const r = await deps.boards.create(body.data);
    if (r.status === "limit") return c.json({ error: "limit_exceeded", message: "Se alcanzó el máximo de tableros" }, 400);
    return c.json({ board: r.board }, 201);
  } catch (err) { return storeError(c, err); }
});

app.get("/api/boards/:id", async (c) => {
  try {
    const board = await deps.boards.get(c.req.param("id"));
    return board ? c.json({ board }) : c.json({ error: "not_found" }, 404);
  } catch (err) { return storeError(c, err); }
});

app.put("/api/boards/:id", async (c) => {
  const body = putBoardBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_body", message: firstIssue(body.error) }, 400);
  const bad = await invalidTools(body.data.board);
  if (bad.length) return c.json({ error: "invalid_tool", message: `Tools inexistentes o de escritura: ${bad.join(", ")}` }, 400);
  try {
    const r = await deps.boards.update(c.req.param("id"), body.data.board, body.data.baseVersion);
    if (r.status === "not_found") return c.json({ error: "not_found" }, 404);
    if (r.status === "conflict") return c.json({ error: "version_conflict", board: r.board }, 409);
    return c.json({ board: r.board });
  } catch (err) { return storeError(c, err); }
});

app.delete("/api/boards/:id", async (c) => {
  const version = Number(c.req.query("version"));
  if (!Number.isInteger(version) || version < 1) return c.json({ error: "invalid_body", message: "falta ?version=N" }, 400);
  try {
    const r = await deps.boards.remove(c.req.param("id"), version);
    if (r.status === "not_found") return c.json({ error: "not_found" }, 404);
    if (r.status === "conflict") return c.json({ error: "version_conflict", board: r.board }, 409);
    return c.json({ ok: true });
  } catch (err) { return storeError(c, err); }
});
```

Imports a sumar en `app.ts`: `type ToolInfo` desde `./tools.js`. `z` ya está importado (v3).

### 3.7 `config.ts` / `index.ts`

```ts
// config.ts
export type DashboardConfig = { /* ... */ dataDir: string };
// en loadConfig:
dataDir: env.DASHBOARD_DATA_DIR?.trim() || "./data",
```

```ts
// index.ts
import { resolve } from "node:path";
import { createBoardStore, filePersistence } from "./boardStore.js";
const boards = createBoardStore(filePersistence(resolve(process.cwd(), config.dataDir)));
const app = createApp({ /* ... */ boards });
// log de arranque: agregar "· tableros en <ruta>" (la ruta no es secreta).
```

`loadConfig` sigue pura (no resuelve rutas). `.gitignore` += `data/`. `env.example` += `# Carpeta de tableros compartidos (boards.json). En producción: volumen persistente.\n# DASHBOARD_DATA_DIR=./data`.

---

## 4. DASH web

### 4.1 Archivos

| Ruta | Acción | Qué |
|---|---|---|
| `web/src/lib/pipeline/types.ts` | Crear | `Role, Unit, Grain, Tz, ColumnInfo, RowSetInfo, FlagInfo, Cell, Row, MeasureRef, Groups, JoinedRow` |
| `web/src/lib/pipeline/schemaWalk.ts` (+test) | Crear | `unwrap`, `extractRowSets`, `collectFlags`, `sourceAvailability`, `PII_ARG_NAMES` |
| `web/src/lib/pipeline/flatten.ts` (+test) | Crear | `toMeasure`, `flattenRowSet` |
| `web/src/lib/pipeline/timeBuckets.ts` (+test) | Crear | `parseLocal`, `bucketTime`, `effectiveGrain`, `nextBucket`, `fillBuckets`, `formatBucket` |
| `web/src/lib/pipeline/aggregate.ts` (+test) | Crear | `aggregate`, `allowedAggs` |
| `web/src/lib/pipeline/pivotScalars.ts` (+test) | Crear | `unpivotRecord` |
| `web/src/lib/pipeline/partial.ts` (+test) | Crear | `detectPartial` |
| `web/src/lib/pipeline/join.ts` (+test) | Crear | `outerJoin`, `fillTimeGaps` |
| `web/src/lib/pipeline/warnings.ts` (+test) | Crear | `Warning`, `warningText` |
| `web/src/lib/pipeline/chartModel.ts` (+test) | Crear | `toChartModel`, `dimensionLabel` |
| `web/src/lib/pipeline/validateWidget.ts` (+test) | Crear | `validateWidget` |
| `web/src/lib/pipeline/args.ts` (+test) | Crear | `roundedLastDays`, `buildSourceArgs`, `newId` |
| `web/src/lib/pipeline/runWidget.ts` (+test) | Crear | `computeWidget` (orquestador puro) |
| `web/src/lib/pipeline/fixtures.ts` | Crear | JSON Schemas (como los emite zod v4) + datos sintéticos de las tools L1 |
| `web/src/lib/format.ts` (+test) | Modificar | `formatByUnit` |
| `web/src/lib/widgetViews.ts` (+test) | Modificar | `SLA_BREACHED: "Vencido"` en `ENUMS` |
| `web/src/lib/types.ts` | Modificar | reexport de tipos de `boardSchema` |
| `web/src/lib/boardsApi.ts` | Crear | `listBoards`, `createBoard`, `saveBoard` (409), `deleteBoard` |
| `web/src/views/DataView.tsx` | Modificar | sub-vista "Indicadores" / "Mis tableros"; prop `active` |
| `web/src/App.tsx` | Modificar | `<DataView catalog={catalog} active={tab === "data"} />` |
| `web/src/components/boards/BoardsView.tsx` | Crear | lista/crea/renombra/borra tableros; grilla |
| `web/src/components/boards/BoardWidgetCard.tsx` | Crear | ejecuta fuentes, computa, muestra gráfico + avisos |
| `web/src/components/boards/useWidgetData.ts` | Crear | hook de fetch N fuentes (anti-carrera) |
| `web/src/components/boards/WidgetEditor.tsx` | Crear | editor por pasos |
| `web/src/components/boards/SourceEditor.tsx` | Crear | una fuente: tool, rowSet, args, llave, medidas |
| `web/src/components/boards/SourcePicker.tsx` | Crear | `<select>` agrupado por dominio con deshabilitadas + motivo |
| `web/src/components/boards/ChartView.tsx` | Crear | Recharts (default export, carga perezosa) |
| `web/src/components/boards/useSeriesPalette.ts` | Crear | resuelve `--series-1..8` a colores concretos (claro/oscuro) |
| `web/src/styles.css` | Modificar | paleta + clases del constructor |
| `web/vite.config.ts` | Modificar | `"recharts"` en `optimizeDeps.include` |

### 4.2 `web/src/lib/pipeline/types.ts`

```ts
export type Role = "time" | "dimension" | "measure" | "none";
export type Unit = "count" | "pct" | "mxn" | "ms" | "s" | "h" | "score";
export type Grain = "hour" | "day" | "week";
export type Tz = "cdmx" | "utc";
export type Agg = "sum" | "avg" | "min" | "max" | "count" | "count_distinct";
export type RowSetKind = "array" | "map" | "record";

export type ColumnInfo = {
  key: string;            // clave punteada relativa a la fila ("tasa_pct", "muestra.mas_antigua", "por_agente.agente")
  label: string;
  role: Role;
  unit: Unit | null;
  grain: Grain | null;
  tz: Tz | null;
  pii: boolean;
  aggDefault: Agg | null;
  additive: boolean;
  inherited?: boolean;    // viene del row set padre (anidados)
  mapKey?: boolean;       // es la clave de un mapa
};

export type RowSetInfo = { id: string; label: string; kind: RowSetKind; path: string; columns: ColumnInfo[] };
export type FlagInfo = { path: string[]; when: true | false | "non-null" };
export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export type MeasureRef = { id: string; column: string; agg: Agg };
export type Groups = Map<string, Record<string, number | null>>;
export type JoinedRow = { key: string } & Record<string, string | number | null>;
export const NULL_KEY = "__null__";
```

### 4.3 `schemaWalk.ts` — clasificar desde el `outputSchema` (cero heurística)

Algoritmo:
1. `unwrap(node)`: si el nodo tiene `anyOf`, toma la primera rama con `type !== "null"` y le mergea los `x-*` del envoltorio (así funciona con `.meta()` antes o después de `.nullable()`). También acepta `type: ["number","null"]`.
2. `extractRowSets(outputSchema)`: baja a `properties.data`. Recorre recursivamente; cada nodo con `x-rows` produce un `RowSetInfo`:
   - `array` → columnas = escalares del ítem (recursivo por objetos con `.`), ruta `data.items`. Sigue bajando por el ítem con segmento `[]` heredando las columnas `time/dimension` del padre con prefijo `<propiedad>.`.
   - `map` → 1.ª columna = clave (`x-key.name`, rol `x-key.role`, `mapKey:true`); resto = columnas del valor objeto, o una sola columna `valor` si el valor es escalar. Si el valor es objeto, sigue bajando con `{}`.
   - `record` → columnas escalares del propio objeto (1 fila). Sigue bajando a sus hijos (un `data` record puede contener mapas/arrays).
3. Columnas: se ignoran sub-arrays/mapas sin `x-rows` y los escalares con `x-flag` (son banderas, no datos).

```ts
import { humanizeKey } from "../format";
import type { ToolInfo } from "../types";
import type { ColumnInfo, FlagInfo, Grain, Role, RowSetInfo, RowSetKind, Tz, Unit } from "./types";

type JsonNode = { [k: string]: unknown; type?: string | string[]; properties?: Record<string, unknown>; items?: unknown; additionalProperties?: unknown; anyOf?: unknown[] };
const isNode = (v: unknown): v is JsonNode => typeof v === "object" && v !== null && !Array.isArray(v);
const xOf = (n: JsonNode) => Object.fromEntries(Object.entries(n).filter(([k]) => k.startsWith("x-")));
const typeOf = (n: JsonNode) => (Array.isArray(n.type) ? n.type.find((t) => t !== "null") : n.type);

export function unwrap(node: unknown): JsonNode | null {
  if (!isNode(node)) return null;
  let n = node;
  for (let i = 0; i < 5 && Array.isArray(n.anyOf); i++) {
    const branch = n.anyOf.find((b) => isNode(b) && b.type !== "null");
    if (!isNode(branch)) break;
    const { anyOf: _ignored, ...rest } = n;
    n = { ...branch, ...xOf(rest) };
  }
  return n;
}

const UNITS = new Set<Unit>(["count", "pct", "mxn", "ms", "s", "h", "score"]);
const ROLES = new Set<Role>(["time", "dimension", "measure"]);

function column(key: string, x: Record<string, unknown>, extra: Partial<ColumnInfo> = {}): ColumnInfo {
  const role = ROLES.has(x["x-role"] as Role) ? (x["x-role"] as Role) : "none";
  const unit = UNITS.has(x["x-unit"] as Unit) ? (x["x-unit"] as Unit) : null;
  const additive = typeof x["x-additive"] === "boolean" ? (x["x-additive"] as boolean) : unit === "count" || unit === "mxn";
  return {
    key,
    label: key.split(".").map(humanizeKey).join(" · "),
    role,
    unit,
    grain: (x["x-grain"] as Grain | undefined) ?? null,
    tz: role === "time" ? ((x["x-tz"] as Tz | undefined) ?? "cdmx") : null,
    pii: x["x-pii"] === true,
    aggDefault: role === "measure" ? ((x["x-agg-default"] as ColumnInfo["aggDefault"]) ?? (additive ? "sum" : "avg")) : null,
    additive,
    ...extra,
  };
}

function collectColumns(n: JsonNode, prefix = ""): ColumnInfo[] {
  const cols: ColumnInfo[] = [];
  for (const [k, raw] of Object.entries(n.properties ?? {})) {
    const c = unwrap(raw);
    if (!c || c["x-rows"] || c["x-flag"]) continue;
    const t = typeOf(c);
    if (t === "object" && c.properties) cols.push(...collectColumns(c, `${prefix}${k}.`));
    else if (t !== "object" && t !== "array") cols.push(column(`${prefix}${k}`, xOf(c)));
  }
  return cols;
}

const inherit = (c: ColumnInfo, prop: string): ColumnInfo => ({ ...c, key: `${prop}.${c.key}`, label: `${humanizeKey(prop)} · ${c.label}`, inherited: true });

function walk(n: JsonNode, path: string[], inherited: ColumnInfo[], out: RowSetInfo[]): void {
  const rows = n["x-rows"] as { id?: unknown; label?: unknown; kind?: RowSetKind } | undefined;
  const prop = path[path.length - 1];
  if (rows && typeof rows.id === "string") {
    const id = rows.id, label = typeof rows.label === "string" ? rows.label : humanizeKey(id);
    const kind: RowSetKind = rows.kind ?? (typeOf(n) === "array" ? "array" : isNode(n.additionalProperties) && !n.properties ? "map" : "record");
    if (kind === "array") {
      const item = unwrap(n.items);
      if (!item) return;
      const own = collectColumns(item);
      out.push({ id, label, kind, path: path.join("."), columns: [...inherited, ...own] });
      const next = [...inherited, ...own.filter((c) => c.role === "time" || c.role === "dimension").map((c) => inherit(c, prop))];
      walkChildren(item, [...path.slice(0, -1), `${prop}[]`], next, out);
      return;
    }
    if (kind === "map") {
      const key = (n["x-key"] ?? {}) as { name?: string; role?: Role; grain?: Grain; tz?: Tz };
      const keyCol = column(key.name ?? "clave", { "x-role": key.role ?? "dimension", "x-grain": key.grain, "x-tz": key.tz }, { mapKey: true });
      const value = unwrap(n.additionalProperties);
      const isObjValue = !!value && typeOf(value) === "object";
      const valueCols = !value ? [] : isObjValue ? collectColumns(value) : [column("valor", xOf(value))];
      out.push({ id, label, kind, path: path.join("."), columns: [...inherited, keyCol, ...valueCols] });
      if (isObjValue) walkChildren(value!, [...path.slice(0, -1), `${prop}{}`], [...inherited, inherit(keyCol, prop)], out);
      return;
    }
    out.push({ id, label, kind: "record", path: path.join("."), columns: [...inherited, ...collectColumns(n)] });
  }
  walkChildren(n, path, inherited, out);
}

function walkChildren(n: JsonNode, path: string[], inherited: ColumnInfo[], out: RowSetInfo[]): void {
  for (const [k, raw] of Object.entries(n.properties ?? {})) {
    const c = unwrap(raw);
    if (c && (typeOf(c) === "object" || typeOf(c) === "array")) walk(c, [...path, k], inherited, out);
  }
}

export function extractRowSets(outputSchema: unknown): RowSetInfo[] {
  const data = unwrap(unwrap(outputSchema)?.properties?.data);
  if (!data) return [];
  const out: RowSetInfo[] = [];
  walk(data, ["data"], [], out);
  return out;
}

/** Banderas de muestra parcial en todo el schema. Rutas con "[]"/"{}" para iterar. */
export function collectFlags(outputSchema: unknown): FlagInfo[] {
  const out: FlagInfo[] = [];
  const visit = (raw: unknown, path: string[]) => {
    const n = unwrap(raw);
    if (!n) return;
    if (n["x-flag"] === "partial") out.push({ path, when: (n["x-flag-when"] as FlagInfo["when"]) ?? true });
    for (const [k, c] of Object.entries(n.properties ?? {})) visit(c, [...path, k]);
    if (n.items) visit(n.items, [...path, "[]"]);
    if (isNode(n.additionalProperties)) visit(n.additionalProperties, [...path, "{}"]);
  };
  visit(outputSchema, []);
  return out;
}

/** Args que identifican a un cliente: una tool que los EXIGE no entra en tableros compartidos. */
export const PII_ARG_NAMES: ReadonlySet<string> = new Set(["phone", "email", "telefono", "session_id", "contact_id", "deal_id", "ticket_id"]);

export type SourceAvailability = { selectable: true; rowSets: RowSetInfo[] } | { selectable: false; reason: string };

export function sourceAvailability(info: ToolInfo): SourceAvailability {
  const no = (reason: string): SourceAvailability => ({ selectable: false, reason });
  if (!info.readOnly) return no("Escritura");
  if (info.async) return no("Asíncrona");
  if (!info.outputSchema) return no("Esta tool aún no declara contrato");
  if (info.outputSchema["x-shape"] === "opaque") return no("Contrato pendiente");
  const required = Array.isArray(info.inputSchema.required) ? (info.inputSchema.required as string[]) : [];
  const groups = Array.isArray(info.outputSchema["x-requires-one-of"]) ? (info.outputSchema["x-requires-one-of"] as string[][]) : [];
  if (required.some((n) => PII_ARG_NAMES.has(n)) || groups.some((g) => g.length > 0 && g.every((n) => PII_ARG_NAMES.has(n))))
    return no("Requiere un dato de cliente");
  const rowSets = extractRowSets(info.outputSchema).filter((rs) => rs.columns.some((c) => c.role === "measure") || rs.kind !== "record");
  return rowSets.length ? { selectable: true, rowSets } : no("Sin datos graficables");
}
```

Ruta resultante (formato persistido en `SourceSpec.rowSet`): `data.items`, `data.por_dia`, `data` (record raíz), `data.por_agente[].ultimas`, `data.por_agente[].errores_modelo_principal`.

### 4.4 `flatten.ts`

```ts
import type { Cell, ColumnInfo, Row, RowSetInfo } from "./types";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const get = (obj: unknown, dotted: string): unknown => dotted.split(".").reduce<unknown>((acc, k) => (isObj(acc) ? acc[k] : undefined), obj);

/** "25", 25, " 25.5 " → número; "", "abc", NaN, null → null. NUNCA 0 por defecto. */
export function toMeasure(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toCell(v: unknown, col: ColumnInfo): Cell {
  if (v === undefined || v === null) return null;
  switch (col.role) {
    case "measure": return toMeasure(v);
    case "time": return typeof v === "string" ? v : null;
    case "dimension": return typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : null;
    default: return typeof v === "object" ? null : (v as Cell);
  }
}

const pick = (node: unknown, cols: ColumnInfo[]): Row => Object.fromEntries(cols.map((c) => [c.key, toCell(get(node, c.key), c)]));

function inheritFrom(rs: RowSetInfo, prop: string, node: unknown, mapKey: string | null): Row {
  const out: Row = {};
  for (const c of rs.columns) {
    if (!c.inherited || !c.key.startsWith(`${prop}.`)) continue;
    out[c.key] = c.mapKey ? toCell(mapKey, c) : toCell(get(node, c.key.slice(prop.length + 1)), c);
  }
  return out;
}

/** Envelope `{data}` + row set → filas planas. Huecos = null. No ordena (eso es del join). */
export function flattenRowSet(envelope: { data: unknown }, rs: RowSetInfo): Row[] {
  let frames: { node: unknown; ctx: Row }[] = [{ node: envelope, ctx: {} }];
  for (const seg of rs.path.split(".")) {
    const name = seg.replace(/(\[\]|\{\})$/, "");
    const next: typeof frames = [];
    for (const f of frames) {
      const child = isObj(f.node) ? f.node[name] : undefined;
      if (seg.endsWith("[]")) {
        if (Array.isArray(child)) for (const item of child) next.push({ node: item, ctx: { ...f.ctx, ...inheritFrom(rs, name, item, null) } });
      } else if (seg.endsWith("{}")) {
        if (isObj(child)) for (const [k, v] of Object.entries(child)) next.push({ node: v, ctx: { ...f.ctx, ...inheritFrom(rs, name, v, k) } });
      } else next.push({ node: child, ctx: f.ctx });
    }
    frames = next;
  }
  const own = rs.columns.filter((c) => !c.inherited);
  const rows: Row[] = [];
  for (const f of frames) {
    if (rs.kind === "array" && Array.isArray(f.node)) for (const item of f.node) rows.push({ ...f.ctx, ...pick(item, own) });
    else if (rs.kind === "map" && isObj(f.node)) {
      const [keyCol, ...vals] = own;
      const scalar = vals.length === 1 && vals[0].key === "valor";
      for (const [k, v] of Object.entries(f.node))
        rows.push({ ...f.ctx, [keyCol.key]: toCell(k, keyCol), ...(scalar && !isObj(v) ? { valor: toCell(v, vals[0]) } : pick(v, vals)) });
    } else if (rs.kind === "record" && isObj(f.node)) rows.push({ ...f.ctx, ...pick(f.node, own) });
  }
  return rows;
}
```

Casos que cubre: `amount` string → número (`toMeasure`); `por_dia` mapa → filas `{dia, sesiones, derivadas, tasa_pct}`; `motivos_de_derivacion` → `{motivo, valor}`; `respuesta_por_mensaje.p50_s` anidado; `por_agente[].ultimas` con `por_agente.agente` heredado; STUB/`{}` → `[]`.

### 4.5 `timeBuckets.ts` (huso CDMX, sin `Date` para strings con offset)

Regla: los timestamps ya llegan como ISO **con offset CDMX** (`timezone.ts` del MCP). El bucket se arma con el **reloj local escrito en el string** (año-mes-día-hora), sin pasar por `Date` (que lo llevaría al huso del navegador). Solo si llega una `Z` (no debería) se convierte a CDMX con `Intl`. Para semanas se usa `Date.UTC` sobre la fecha civil (aritmética de calendario, independiente del huso).

```ts
import type { Cell, Grain } from "./types";

const RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:\.\d+)?)?)?)?(Z|[+-]\d{2}:?\d{2})?$/;
type Parsed = { y: number; m: number; d: number; h: number | null };
const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const ymd = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
const DAY = 86_400_000;

export function parseLocal(value: string): Parsed | null {
  const mt = RE.exec(value.trim());
  if (!mt) return null;
  if (mt[7] === "Z") {
    const t = Date.parse(value);
    if (Number.isNaN(t)) return null;
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t));
    const g = (k: string) => Number(parts.find((p) => p.type === k)?.value);
    return { y: g("year"), m: g("month"), d: g("day"), h: g("hour") % 24 };
  }
  return { y: +mt[1], m: +mt[2], d: +mt[3], h: mt[4] !== undefined ? +mt[4] : null };
}

/** hour → "YYYY-MM-DDTHH"; day → "YYYY-MM-DD"; week → lunes "YYYY-MM-DD". Sin hora y grano hour → null. */
export function bucketTime(value: Cell, grain: Grain): string | null {
  if (typeof value !== "string") return null;
  const p = parseLocal(value);
  if (!p) return null;
  if (grain === "hour") return p.h === null ? null : `${ymd(p.y, p.m, p.d)}T${pad(p.h)}`;
  if (grain === "day") return ymd(p.y, p.m, p.d);
  const t = Date.UTC(p.y, p.m - 1, p.d);
  const monday = new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY);
  return ymd(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
}

export const GRAIN_ORDER: Record<Grain, number> = { hour: 0, day: 1, week: 2 };

/** Si la columna ya viene a un grano más grueso que el pedido, se usa el de la columna (y se avisa). */
export function effectiveGrain(requested: Grain, column: Grain | null): Grain {
  return column && GRAIN_ORDER[column] > GRAIN_ORDER[requested] ? column : requested;
}

export function nextBucket(key: string, grain: Grain): string {
  const [date, hh] = key.split("T");
  const [y, m, d] = date.split("-").map(Number);
  if (grain === "hour") {
    const h = Number(hh) + 1;
    if (h < 24) return `${date}T${pad(h)}`;
    const t = new Date(Date.UTC(y, m - 1, d) + DAY);
    return `${ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())}T00`;
  }
  const t = new Date(Date.UTC(y, m - 1, d) + (grain === "week" ? 7 : 1) * DAY);
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Todos los buckets entre el menor y el mayor (inclusive). Si superaría `max`, devuelve las claves ordenadas sin rellenar. */
export function fillBuckets(keys: string[], grain: Grain, max = 2200): string[] {
  const sorted = [...new Set(keys)].sort();
  if (sorted.length < 2) return sorted;
  const out: string[] = [];
  for (let k = sorted[0]; k <= sorted[sorted.length - 1]; k = nextBucket(k, grain)) {
    out.push(k);
    if (out.length > max) return sorted;
  }
  return out;
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function formatBucket(key: string, grain: Grain): string {
  const [date, hh] = key.split("T");
  const [, m, d] = date.split("-").map(Number);
  const base = `${pad(d)} ${MONTHS[m - 1]}`;
  if (grain === "hour") return `${base} ${hh}h`;
  return grain === "week" ? `sem. ${base}` : base;
}
```

Gotcha documentado: `intents_distribution.periodo` (con `group_by`) es medianoche **UTC** expresada en CDMX (`2026-10-01T18:00:00-06:00` representa el día UTC `2026-10-02`). Bucketizar por día CDMX lo corre un día. No se "corrige" en silencio: la columna trae `x-tz:"utc"` y el pipeline emite el aviso `tz_utc`. Ídem `handoffs_sentiment_trend.periodo` (L6).

### 4.6 `aggregate.ts`

```ts
import type { Agg, ColumnInfo, Groups, MeasureRef, Row } from "./types";

type Acc = { rows: number; count: number; sum: number; min: number; max: number; distinct: Set<string> };
const fresh = (): Acc => ({ rows: 0, count: 0, sum: 0, min: Infinity, max: -Infinity, distinct: new Set() });

/**
 * Agrupa por la clave que devuelve keyOf (null = fila descartada y contada).
 * count "*" = filas del grupo; count <col> = no-nulos; count_distinct = valores distintos no-nulos;
 * sum/avg/min/max sobre números no-nulos; sin números → null (hueco, NUNCA 0).
 */
export function aggregate(rows: Row[], keyOf: (r: Row) => string | null, measures: MeasureRef[]): { groups: Groups; nullKeys: number; multiRow: boolean } {
  const acc = new Map<string, Map<string, Acc>>();
  let nullKeys = 0;
  for (const r of rows) {
    const k = keyOf(r);
    if (k === null) { nullKeys++; continue; }
    let g = acc.get(k);
    if (!g) acc.set(k, (g = new Map()));
    for (const m of measures) {
      let a = g.get(m.id);
      if (!a) g.set(m.id, (a = fresh()));
      a.rows++;
      const v = m.column === "*" ? null : r[m.column];
      if (m.agg === "count") { if (m.column === "*" || (v !== null && v !== undefined)) a.count++; continue; }
      if (m.agg === "count_distinct") { if (v !== null && v !== undefined) a.distinct.add(String(v)); continue; }
      if (typeof v === "number") { a.count++; a.sum += v; a.min = Math.min(a.min, v); a.max = Math.max(a.max, v); }
    }
  }
  const groups: Groups = new Map();
  let multiRow = false;
  for (const [k, g] of acc) {
    const out: Record<string, number | null> = {};
    for (const m of measures) {
      const a = g.get(m.id) ?? fresh();
      if (a.rows > 1) multiRow = true;
      out[m.id] = finalize(m.agg, a);
    }
    groups.set(k, out);
  }
  return { groups, nullKeys, multiRow };
}

function finalize(agg: Agg, a: Acc): number | null {
  switch (agg) {
    case "count": return a.count;
    case "count_distinct": return a.distinct.size;
    case "sum": return a.count ? a.sum : null;
    case "avg": return a.count ? a.sum / a.count : null;
    case "min": return a.count ? a.min : null;
    case "max": return a.count ? a.max : null;
  }
}

/** Agregaciones que el editor ofrece para una columna. Tasas/promedios/percentiles nunca se suman. */
export function allowedAggs(col: ColumnInfo | "*"): Agg[] {
  if (col === "*") return ["count"];
  if (col.pii || col.role === "dimension") return ["count", "count_distinct"];
  if (col.role !== "measure") return ["count"];
  return col.additive ? ["sum", "avg", "min", "max", "count"] : ["avg", "min", "max", "count"];
}
```

"Tasas no agregables": `pct` (y `s/ms/h/score`) tienen `additive:false` ⇒ `sum` no se ofrece y `validateWidget` lo rechaza. `avg` de tasas entre filas es un **promedio simple, no ponderado** (no hay denominador): si algún grupo tuvo >1 fila (`multiRow`) para una medida no aditiva con `avg`, se emite `approx_avg`.

### 4.7 `pivotScalars.ts` (records de escalares: funnel, error_rate, response_time)

```ts
import type { Groups, MeasureRef, Row } from "./types";

/** Record de 1 fila → una fila por medida elegida: clave = etiqueta de la medida, valor en `seriesId`. */
export function unpivotRecord(rows: Row[], measures: MeasureRef[], seriesId: string, labelOf: (m: MeasureRef) => string): Groups {
  const groups: Groups = new Map();
  const row = rows[0];
  if (!row) return groups;
  for (const m of measures) {
    const v = row[m.column];
    groups.set(labelOf(m), { [seriesId]: typeof v === "number" ? v : null });
  }
  return groups;
}
```

Con `join.kind === "measure"` cada fuente aporta **una serie** (`s<i>`), y las categorías del eje X son las etiquetas de las medidas (de todas las fuentes, en orden de aparición). Unidades distintas entre las medidas elegidas ⇒ aviso `mixed_units`.

### 4.8 `partial.ts`

```ts
import type { FlagInfo } from "./types";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function valuesAt(node: unknown, path: string[]): unknown[] {
  if (path.length === 0) return [node];
  const [seg, ...rest] = path;
  if (seg === "[]") return Array.isArray(node) ? node.flatMap((n) => valuesAt(n, rest)) : [];
  if (seg === "{}") return isObj(node) ? Object.values(node).flatMap((n) => valuesAt(n, rest)) : [];
  return isObj(node) ? valuesAt(node[seg], rest) : [];
}

/** true si alguna bandera declarada indica muestra parcial. `envelope` = {data} (las rutas arrancan en "data"). */
export function detectPartial(envelope: { data: unknown }, flags: FlagInfo[]): boolean {
  return flags.some((f) =>
    valuesAt(envelope, f.path).some((v) => (f.when === "non-null" ? v !== null && v !== undefined && v !== "" : v === f.when)),
  );
}
```

### 4.9 `join.ts` (full outer join N-ario)

```ts
import { fillBuckets } from "./timeBuckets";
import type { Grain, Groups, JoinedRow } from "./types";

export type SourceGroups = { seriesIds: string[]; groups: Groups };
export type JoinKind = "time" | "dimension" | "measure";

/**
 * Unión de todas las claves de todas las fuentes. Valor ausente = null (NUNCA 0).
 * Orden: time → ascendente lexicográfico (las claves normalizadas lo permiten; ordena por_dia desordenado);
 * dimension → por la 1.ª serie desc (null al final), empate por clave; measure → orden de aparición.
 * `overlap` = false si hay ≥2 fuentes con datos y ninguna clave aparece en dos fuentes.
 */
export function outerJoin(sources: SourceGroups[], kind: JoinKind): { rows: JoinedRow[]; overlap: boolean } {
  const order: string[] = [];
  const presence = new Map<string, number>();
  for (const s of sources)
    for (const k of s.groups.keys()) {
      if (!presence.has(k)) order.push(k);
      presence.set(k, (presence.get(k) ?? 0) + 1);
    }
  const keys = kind === "time" ? [...order].sort() : order;
  const rows = keys.map((key) => {
    const row: JoinedRow = { key };
    for (const s of sources) {
      const g = s.groups.get(key);
      for (const id of s.seriesIds) row[id] = g?.[id] ?? null;
    }
    return row;
  });
  if (kind === "dimension") {
    const first = sources[0]?.seriesIds[0];
    if (first) rows.sort((a, b) => num(b[first]) - num(a[first]) || a.key.localeCompare(b.key));
  }
  const withData = sources.filter((s) => s.groups.size > 0).length;
  const overlap = withData < 2 || [...presence.values()].some((n) => n >= 2);
  return { rows, overlap };
}
const num = (v: unknown) => (typeof v === "number" ? v : -Infinity);

/** Inserta filas todo-null para buckets faltantes entre el primero y el último (huecos visibles). */
export function fillTimeGaps(rows: JoinedRow[], grain: Grain, seriesIds: string[]): JoinedRow[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return fillBuckets(rows.map((r) => r.key), grain).map(
    (key) => byKey.get(key) ?? ({ key, ...Object.fromEntries(seriesIds.map((id) => [id, null])) } as JoinedRow),
  );
}
```

IDs de serie: **`s<índiceFuente>m<índiceMedida>`** (ej. `s0m0`, `s1m2`). Nunca usar puntos: Recharts interpreta `dataKey="a.b"` como ruta anidada (`row.a.b`). En modo `measure`, `s<índiceFuente>`.

### 4.10 `warnings.ts`

```ts
import type { Grain, Unit } from "./types";

export type Warning =
  | { code: "source_error"; alias: string; message: string }
  | { code: "source_stub"; alias: string }
  | { code: "source_empty"; alias: string }
  | { code: "partial"; alias: string }
  | { code: "contract_changed"; alias: string; detail: string }
  | { code: "null_keys_dropped"; alias: string; count: number }
  | { code: "grain_too_fine"; alias: string; requested: Grain; used: Grain }
  | { code: "tz_utc"; alias: string }
  | { code: "tz_mixed" }
  | { code: "approx_avg"; alias: string; column: string }
  | { code: "no_overlap" }
  | { code: "mixed_units"; units: (Unit | "sin unidad")[] }
  | { code: "too_many_categories"; shown: number; total: number }
  | { code: "pie_first_series_only" };

export function warningText(w: Warning, labelOf: (alias: string) => string): string {
  switch (w.code) {
    case "source_error": return `${labelOf(w.alias)}: no se pudieron leer los datos (${w.message}).`;
    case "source_stub": return `${labelOf(w.alias)}: esta métrica todavía no está disponible.`;
    case "source_empty": return `${labelOf(w.alias)}: sin datos en este período.`;
    case "partial": return `${labelOf(w.alias)}: muestra parcial (la fuente truncó o paginó los datos).`;
    case "contract_changed": return `${labelOf(w.alias)}: la forma de los datos cambió (${w.detail}). Editá el widget.`;
    case "null_keys_dropped": return `${labelOf(w.alias)}: ${w.count} filas sin valor en la llave quedaron afuera.`;
    case "grain_too_fine": return `${labelOf(w.alias)}: la fuente viene por ${w.used}; no se puede ver por ${w.requested}.`;
    case "tz_utc": return `${labelOf(w.alias)}: agrupa por día en UTC; puede verse corrida respecto de la hora de CDMX.`;
    case "tz_mixed": return "Se cruzan fuentes con distinto huso (UTC y CDMX): los días pueden no coincidir exactamente.";
    case "approx_avg": return `${labelOf(w.alias)}: promedio simple de tasas/promedios (aproximado, no ponderado).`;
    case "no_overlap": return "Las fuentes no tienen ninguna clave en común: el cruce no muestra coincidencias.";
    case "mixed_units": return `Unidades mezcladas (${w.units.join(", ")}): conviene una tabla o separar el widget.`;
    case "too_many_categories": return `Se muestran ${w.shown} de ${w.total} categorías.`;
    case "pie_first_series_only": return "La torta muestra solo la primera serie.";
  }
}
```

Etiquetas de grano para `grain_too_fine`: mapear `hour→"hora"`, `day→"día"`, `week→"semana"` dentro de `warningText` (helper local).

### 4.11 `chartModel.ts`

```ts
import type { ChartSpec } from "../types";
import type { Warning } from "./warnings";
import type { JoinedRow, Unit } from "./types";

export type SeriesMeta = { id: string; label: string; unit: Unit | null; additive: boolean };
export type ChartSeries = SeriesMeta & { axis: "left" | "right"; colorIndex: number };
export type ChartModel = {
  type: ChartSpec["type"];
  stacked: boolean;
  rows: Array<Record<string, string | number | null>>; // cada fila: key, label, s0m0, s1m0...
  series: ChartSeries[];
  pie: Array<{ label: string; value: number }> | null;
  warnings: Warning[];
};

/** Modelo agnóstico de Recharts: el componente solo lo dibuja. */
export function toChartModel(joined: JoinedRow[], series: SeriesMeta[], chart: ChartSpec, keyLabel: (key: string) => string): ChartModel {
  const warnings: Warning[] = [];
  const units = [...new Set(series.map((s) => s.unit ?? "sin unidad"))] as (Unit | "sin unidad")[];
  if (units.length > 2) warnings.push({ code: "mixed_units", units });
  // 1.ª unidad → eje izquierdo; 2.ª → derecho; 3.ª+ → izquierdo (con aviso).
  const cs: ChartSeries[] = series.map((s, i) => ({ ...s, axis: units.indexOf(s.unit ?? "sin unidad") === 1 ? "right" : "left", colorIndex: i % 8 }));
  const rows = joined.map((r) => ({ ...r, label: keyLabel(r.key) }));

  let pie: ChartModel["pie"] = null;
  if (chart.type === "pie" && cs[0]) {
    const s = cs[0];
    if (cs.length > 1) warnings.push({ code: "pie_first_series_only" });
    const items = rows
      .map((r) => ({ label: String(r.label), value: r[s.id] }))
      .filter((x): x is { label: string; value: number } => typeof x.value === "number" && x.value > 0)
      .sort((a, b) => b.value - a.value);
    const top = chart.topN ?? 8;
    if (items.length > top) {
      warnings.push({ code: "too_many_categories", shown: top, total: items.length });
      // "Otros" solo tiene sentido si la medida es aditiva (no se suman tasas).
      pie = s.additive ? [...items.slice(0, top - 1), { label: "Otros", value: items.slice(top - 1).reduce((n, x) => n + x.value, 0) }] : items.slice(0, top);
    } else pie = items;
  }
  return { type: chart.type, stacked: chart.stacked === true, rows, series: cs, pie, warnings };
}

const ENUM_LABELS: Record<string, string> = { SLA_OK: "En tiempo", SLA_WARNING: "En riesgo", SLA_BREACHED: "Vencido", SIN_CLASIFICAR: "Sin clasificar", DECISION_DEL_BOT: "Decisión del bot" };

/** Etiqueta legible de una dimensión ("FUERA_DE_TEMA" → "Fuera de tema"; NULL_KEY → "Sin dato"). */
export function dimensionLabel(key: string): string {
  if (key === "__null__") return "Sin dato";
  if (ENUM_LABELS[key]) return ENUM_LABELS[key];
  if (key.length <= 3 || !/^[A-Z0-9_]+$/.test(key)) return key;
  const s = key.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
```

### 4.12 `args.ts`

```ts
import type { DateRange } from "../widgets";

/** Rango relativo con `to` redondeado HACIA ARRIBA a la hora: misma clave de caché durante la hora. */
export function roundedLastDays(days: number, now: Date = new Date()): DateRange {
  const to = new Date(now);
  to.setUTCMinutes(0, 0, 0);
  if (to.getTime() < now.getTime()) to.setUTCHours(to.getUTCHours() + 1);
  return { from: new Date(to.getTime() - days * 86_400_000).toISOString(), to: to.toISOString() };
}

/** Args persistidos + from/to solo si el inputSchema los declara (mismo criterio que buildWidgetArgs). */
export function buildSourceArgs(inputSchema: { properties?: Record<string, unknown> } | undefined, range: DateRange, args: Record<string, unknown>): Record<string, unknown> {
  const props = inputSchema?.properties ?? {};
  return { ...args, ...("from" in props ? { from: range.from } : {}), ...("to" in props ? { to: range.to } : {}) };
}

/** IDs de tablero/widget. crypto.randomUUID no existe en HTTP no-localhost → fallback. */
export function newId(prefix: "w" | "b"): string {
  const raw = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${raw.slice(0, 12).toLowerCase()}`;
}
```

### 4.13 `validateWidget.ts`

```ts
import type { BoardWidget, ToolInfo } from "../types";
import { allowedAggs } from "./aggregate";
import { sourceAvailability } from "./schemaWalk";

export type Validation = { ok: boolean; errors: string[] };

export function validateWidget(w: BoardWidget, catalog: ToolInfo[]): Validation {
  const errors: string[] = [];
  if (w.sources.length < 1 || w.sources.length > 6) errors.push("Un widget lleva entre 1 y 6 fuentes.");
  if (new Set(w.sources.map((s) => s.alias)).size !== w.sources.length) errors.push("Hay alias repetidos.");
  for (const s of w.sources) {
    const name = s.label ?? s.alias;
    const info = catalog.find((t) => t.name === s.tool);
    if (!info) { errors.push(`${name}: la tool ${s.tool} no está en el catálogo.`); continue; }
    const av = sourceAvailability(info);
    if (!av.selectable) { errors.push(`${name}: ${av.reason}.`); continue; }
    const rs = av.rowSets.find((r) => r.path === s.rowSet);
    if (!rs) { errors.push(`${name}: el conjunto de filas "${s.rowSet}" ya no existe en el contrato.`); continue; }
    const col = (key: string | undefined) => rs.columns.find((c) => c.key === key);
    if (w.join.kind === "time" && col(s.timeColumn)?.role !== "time") errors.push(`${name}: elegí una columna de tiempo.`);
    if (w.join.kind === "dimension") {
      const d = col(s.dimensionColumn);
      if (!d || d.role !== "dimension" || d.pii) errors.push(`${name}: elegí una dimensión (no personal).`);
    }
    if (w.join.kind === "measure" && rs.kind !== "record") errors.push(`${name}: "por medida" solo aplica a resúmenes (record).`);
    for (const m of s.measures) {
      const c = m.column === "*" ? "*" : col(m.column);
      if (!c) { errors.push(`${name}: la columna ${m.column} no existe.`); continue; }
      if (!allowedAggs(c).includes(m.agg)) errors.push(`${name}: "${m.agg}" no aplica a ${m.column}.`);
      if (w.join.kind === "measure" && (c === "*" || c.role !== "measure")) errors.push(`${name}: en "por medida" solo van medidas.`);
    }
    const required = Array.isArray(info.inputSchema.required) ? (info.inputSchema.required as string[]) : [];
    for (const r of required) if (r !== "from" && r !== "to" && (s.args[r] === undefined || s.args[r] === "")) errors.push(`${name}: falta el parámetro ${r}.`);
    const groups = (info.outputSchema?.["x-requires-one-of"] as string[][] | undefined) ?? [];
    for (const g of groups) if (!g.some((k) => s.args[k] !== undefined && s.args[k] !== "")) errors.push(`${name}: completá uno de ${g.join(" / ")}.`);
  }
  return { ok: errors.length === 0, errors };
}
```

### 4.14 `runWidget.ts` — orquestador puro

```ts
import type { BoardWidget, ToolInfo, ToolResult } from "../types";
import { aggregate } from "./aggregate";
import { dimensionLabel, toChartModel, type ChartModel, type SeriesMeta } from "./chartModel";
import { flattenRowSet } from "./flatten";
import { fillTimeGaps, outerJoin, type SourceGroups } from "./join";
import { detectPartial } from "./partial";
import { unpivotRecord } from "./pivotScalars";
import { collectFlags, extractRowSets } from "./schemaWalk";
import { bucketTime, effectiveGrain, formatBucket } from "./timeBuckets";
import { NULL_KEY, type MeasureRef, type Row } from "./types";
import type { Warning } from "./warnings";

export type SourceOutcome = { status: "ok"; result: ToolResult } | { status: "error"; message: string };
export type WidgetComputation = { model: ChartModel | null; warnings: Warning[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStub = (d: unknown) => isObj(d) && typeof d.mensaje === "string" && "motivo_bloqueo" in d;

export function computeWidget(w: BoardWidget, outcomes: Record<string, SourceOutcome | undefined>, catalog: ToolInfo[]): WidgetComputation {
  const warnings: Warning[] = [];
  const parts: SourceGroups[] = [];
  const series: SeriesMeta[] = [];
  const tzs = new Set<string>();
  const grain = w.join.kind === "time" ? w.join.grain : null;
  let usedGrain = grain;

  w.sources.forEach((s, si) => {
    const info = catalog.find((t) => t.name === s.tool);
    const rs = info ? extractRowSets(info.outputSchema).find((r) => r.path === s.rowSet) : undefined;
    const label = s.label ?? s.alias;
    const measureLabel = (m: MeasureRef, i: number) => s.measures[i].label ?? (m.column === "*" ? "Filas" : rs?.columns.find((c) => c.key === m.column)?.label ?? m.column);
    const refs: MeasureRef[] = s.measures.map((m, mi) => ({ id: w.join.kind === "measure" ? `s${si}` : `s${si}m${mi}`, column: m.column, agg: m.agg }));
    const seriesIds = w.join.kind === "measure" ? [`s${si}`] : refs.map((r) => r.id);
    const empty = (): void => void parts.push({ seriesIds, groups: new Map() });

    // Las series se declaran SIEMPRE (aunque la fuente falle) para que colores/leyenda sean estables.
    if (w.join.kind === "measure") series.push({ id: `s${si}`, label, unit: unitOf(rs, s.measures[0]?.column), additive: false });
    else refs.forEach((r, mi) => {
      const c = rs?.columns.find((x) => x.key === r.column);
      series.push({ id: r.id, label: `${label} · ${measureLabel(r, mi)}`, unit: r.agg === "count" || r.agg === "count_distinct" ? "count" : (c?.unit ?? null), additive: r.agg === "count" || r.agg === "count_distinct" || r.agg === "sum" ? true : (c?.additive ?? false) });
    });

    if (!info || !rs) { warnings.push({ code: "contract_changed", alias: s.alias, detail: !info ? "tool ausente" : `sin ${s.rowSet}` }); return empty(); }
    const out = outcomes[s.alias];
    if (!out) return empty(); // todavía cargando
    if (out.status === "error") { warnings.push({ code: "source_error", alias: s.alias, message: out.message }); return empty(); }
    if (!out.result.ok) { warnings.push({ code: "source_error", alias: s.alias, message: out.result.error ?? "error de n8n" }); return empty(); }
    const data = out.result.data;
    if (isStub(data)) { warnings.push({ code: "source_stub", alias: s.alias }); return empty(); }
    if (isObj(data) && typeof data.error === "string") { warnings.push({ code: "source_error", alias: s.alias, message: data.error }); return empty(); }
    if (isObj(data) && data.found === false) { warnings.push({ code: "source_empty", alias: s.alias }); return empty(); }

    const env = { data };
    if (detectPartial(env, collectFlags(info.outputSchema))) warnings.push({ code: "partial", alias: s.alias });
    const rows: Row[] = flattenRowSet(env, rs);
    if (rows.length === 0) { warnings.push({ code: "source_empty", alias: s.alias }); return empty(); }

    if (w.join.kind === "measure") {
      return void parts.push({ seriesIds, groups: unpivotRecord(rows, refs, `s${si}`, (m) => measureLabel(m, refs.indexOf(m))) });
    }

    let keyOf: (r: Row) => string | null;
    if (w.join.kind === "time") {
      const tcol = rs.columns.find((c) => c.key === s.timeColumn)!;
      const g = effectiveGrain(grain!, tcol.grain);
      if (g !== grain) { warnings.push({ code: "grain_too_fine", alias: s.alias, requested: grain!, used: g }); usedGrain = g; }
      if (tcol.tz === "utc") warnings.push({ code: "tz_utc", alias: s.alias });
      tzs.add(tcol.tz ?? "cdmx");
      keyOf = (r) => bucketTime(r[tcol.key], g);
    } else {
      keyOf = (r) => { const v = r[s.dimensionColumn!]; return v === null || v === undefined || v === "" ? NULL_KEY : String(v); };
    }
    const agg = aggregate(rows, keyOf, refs);
    if (agg.nullKeys > 0) warnings.push({ code: "null_keys_dropped", alias: s.alias, count: agg.nullKeys });
    if (agg.multiRow) for (const r of refs) {
      const c = rs.columns.find((x) => x.key === r.column);
      if (r.agg === "avg" && c && !c.additive) warnings.push({ code: "approx_avg", alias: s.alias, column: c.label });
    }
    parts.push({ seriesIds, groups: agg.groups });
  });

  if (tzs.size > 1) warnings.push({ code: "tz_mixed" });
  const { rows, overlap } = outerJoin(parts, w.join.kind);
  if (!overlap) warnings.push({ code: "no_overlap" });
  const allIds = parts.flatMap((p) => p.seriesIds);
  const joined = w.join.kind === "time" && usedGrain ? fillTimeGaps(rows, usedGrain, allIds) : rows;
  const keyLabel = w.join.kind === "time" ? (k: string) => formatBucket(k, usedGrain!) : w.join.kind === "dimension" ? dimensionLabel : (k: string) => k;
  const model = toChartModel(joined, series, w.chart, keyLabel);
  return { model, warnings: [...warnings, ...model.warnings] };
}

function unitOf(rs: ReturnType<typeof extractRowSets>[number] | undefined, column: string | undefined) {
  return rs?.columns.find((c) => c.key === column)?.unit ?? null;
}
```

Nota de mezcla de granos: si una fuente fuerza un grano más grueso (`usedGrain`), las demás fuentes ya bucketizadas al grano fino NO se re-bucketizan en esta versión: el aviso `grain_too_fine` lo explica. Mejora futura: re-bucketizar todas al grano más grueso. (Opcional en L3 si sale barato: calcular primero `usedGrain` = máximo de `effectiveGrain` de todas las fuentes y usarlo para todas. **Recomendado hacerlo así**: dos pasadas — 1) calcular `usedGrain`, 2) bucketizar.)

### 4.15 `format.ts` — `formatByUnit`

```ts
export function formatByUnit(v: number | null | undefined, unit: string | null): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  switch (unit) {
    case "mxn": return formatMoney(v);
    case "ms": return formatDuration(v);
    case "s": return formatDuration(v * 1_000);
    case "h": return formatDuration(v * 3_600_000);
    case "pct": return `${formatNumber(v)}%`;
    default: return formatNumber(v);
  }
}
```

### 4.16 Tipos compartidos y API

`web/src/lib/types.ts` (agregar):

```ts
export type { Board, BoardInput, BoardWidget, SourceSpec, JoinSpec, ChartSpec, MeasureSpec, RangeSpec } from "../../../server/src/boardSchema";
```
(solo `export type`: no arrastra `zod` ni nada de servidor al bundle.)

`web/src/lib/boardsApi.ts`:

```ts
import { api, ApiError } from "./api";
import type { Board, BoardInput } from "./types";

export const listBoards = () => api<{ boards: Board[] }>("/api/boards").then((r) => r.boards);
export const createBoard = (input: BoardInput) => api<{ board: Board }>("/api/boards", { method: "POST", body: input }).then((r) => r.board);

export type SaveOutcome = { status: "ok"; board: Board } | { status: "conflict"; board: Board } | { status: "gone" };

export async function saveBoard(id: string, baseVersion: number, input: BoardInput): Promise<SaveOutcome> {
  try {
    const r = await api<{ board: Board }>(`/api/boards/${encodeURIComponent(id)}`, { method: "PUT", body: { baseVersion, board: input } });
    return { status: "ok", board: r.board };
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) return { status: "conflict", board: (err.body as { board: Board }).board };
    if (err instanceof ApiError && err.status === 404) return { status: "gone" };
    throw err;
  }
}

export const deleteBoard = (b: Board) => api(`/api/boards/${encodeURIComponent(b.id)}?version=${b.version}`, { method: "DELETE" });

export const toInput = (b: Board): BoardInput => ({ name: b.name, widgets: b.widgets });
```

### 4.17 Componentes (finos; sin lógica de negocio)

**`App.tsx`**: única línea cambia → `<DataView catalog={catalog} active={tab === "data"} />`.

**`DataView.tsx`**:

```tsx
type Sub = "widgets" | "boards";
export function DataView({ catalog, active = true }: { catalog: Catalog; active?: boolean }) {
  const [sub, setSub] = useState<Sub>("widgets");
  const [days, setDays] = useState(7);
  return (
    <>
      <div className="subnav" role="tablist" aria-label="Datos">
        <button role="tab" aria-selected={sub === "widgets"} onClick={() => setSub("widgets")}>Indicadores</button>
        <button role="tab" aria-selected={sub === "boards"} onClick={() => setSub("boards")}>Mis tableros</button>
      </div>
      {sub === "widgets" ? (/* filtros + grilla actual SIN cambios */) : <BoardsView catalog={catalog} active={active} />}
    </>
  );
}
```
`BoardsView` se monta **condicionalmente** (no `hidden`) para no medir gráficos ocultos.

**`useWidgetData.ts`** (hook; patrón anti-carrera de `WidgetCard`):

```ts
export function useWidgetData(widget: BoardWidget | null, catalog: Catalog, enabled: boolean) {
  const [outcomes, setOutcomes] = useState<Record<string, SourceOutcome>>({});
  const [loading, setLoading] = useState(false);
  const [at, setAt] = useState<Date | null>(null);
  const req = useRef(0);
  const reload = useCallback(async () => {
    if (!widget || !enabled) return;
    const mine = ++req.current;
    setLoading(true);
    const range = roundedLastDays(widget.range.days);
    const entries = await Promise.all(widget.sources.map(async (s): Promise<[string, SourceOutcome]> => {
      const info = catalog.tools.find((t) => t.name === s.tool);
      if (!info?.readOnly) return [s.alias, { status: "error", message: "tool no disponible o de escritura" }];
      try {
        const res = await api<{ status: string; result?: ToolResult }>(`/api/tools/${encodeURIComponent(s.tool)}/call`, { method: "POST", body: { args: buildSourceArgs(info.inputSchema, range, s.args) } });
        return res.status === "ok" && res.result ? [s.alias, { status: "ok", result: res.result }] : [s.alias, { status: "error", message: "la tool no devolvió una lectura" }];
      } catch (err) {
        return [s.alias, { status: "error", message: err instanceof Error ? err.message : String(err) }];
      }
    }));
    if (mine !== req.current) return;
    setOutcomes(Object.fromEntries(entries));
    setLoading(false);
    setAt(new Date());
  }, [widget, catalog, enabled]);
  useEffect(() => void reload(), [reload]);
  const computed = useMemo(() => (widget ? computeWidget(widget, outcomes, catalog.tools) : null), [widget, outcomes, catalog]);
  return { computed, loading, at, reload };
}
```
Una fuente que falla NO rompe el widget (cada promesa captura su error → aviso `source_error`).

**`BoardsView.tsx`** — estado y flujo:
- `boards: Board[] | null`, `selectedId`, `editing: { widget: BoardWidget; isNew: boolean } | null`, `banner: string | null`, `saving`.
- Al montar: `listBoards()`; si vacío, CTA "Crear tablero".
- Barra: `<select>` de tableros, botones "Nuevo tablero" (input de nombre inline), "Renombrar", "Borrar" (`window.confirm("¿Borrar el tablero X? No se puede deshacer (queda backup .bak de la versión anterior del archivo).")`), "Agregar widget".
- `persist(next: BoardInput)`: `saveBoard(board.id, board.version, next)`; `ok` → reemplazar en estado; `conflict` → reemplazar por `board` del servidor + `banner = "Otra persona modificó este tablero. Se cargó la última versión; tu cambio no se guardó: volvé a aplicarlo."`; `gone` → recargar lista + banner. Errores de red → banner `.bad`, el estado local NO se modifica.
- Grilla `.widgets` con `BoardWidgetCard` por widget (`key=widget.id`).
- Al guardar desde el editor: reemplaza/agrega el widget en `board.widgets` y llama `persist`.

**`BoardWidgetCard.tsx`**:
```tsx
const ChartView = lazy(() => import("./ChartView"));
// ...
const { computed, loading, at, reload } = useWidgetData(widget, catalog, active);
// header: título + Actualizar + Editar + Quitar (confirm)
// cuerpo: loading → "Cargando…"; computed.model → <Suspense fallback={<p className="muted">Cargando gráfico…</p>}><ChartView model={computed.model} active={active} /></Suspense>
// avisos: <ul className="warnings">{computed.warnings.map(w => <li key=...>{warningText(w, aliasLabel)}</li>)}</ul>  (dedupe por texto)
// pie: "Actualizado a las HH:MM"
```

**`WidgetEditor.tsx`** — pasos en una sola tarjeta (`.editor`), estado `draft: BoardWidget`:
1. **General**: título, tipo (`bar|line|pie|table`), rango (1/7/30 días), apilado (solo bar).
2. **Llave del cruce**: `time` (+grano hora/día/semana) | `dimension` | `measure` (habilitado solo si todas las fuentes elegidas son `record`). Default: `time/day`.
3. **Fuentes** (1..6, botón "Agregar fuente", "Quitar"): un `SourceEditor` por fuente; alias automático `a`,`b`,`c`…
4. **Vista previa**: botón "Probar" → `useWidgetData(draft, catalog, previewOn)` + `ChartView` + avisos.
5. **Guardar**: `validateWidget(draft, catalog.tools)`; con errores → lista `.field .err`; si ok → `onSave(draft)`. "Cancelar" descarta.

**`SourceEditor.tsx`** (una fuente):
- `SourcePicker` → al cambiar tool: resetea rowSet al primero de `sourceAvailability(info).rowSets`, args `{}`, medidas = 1.ª medida con `aggDefault` (o `{column:"*", agg:"count"}` si no hay medidas).
- `<select>` de row set (`rs.label`).
- Columna de llave según `join.kind`: tiempo → columnas `role==="time"`; dimensión → `role==="dimension" && !pii`.
- Args: `fieldsFromSchema(info.inputSchema)` **filtrando `from`/`to`**; render igual que `ToolForm` (inputs controlados); valores → `buildArgs` al confirmar. Leyenda fija: "El tablero es compartido: no pongas datos de clientes en los parámetros."
- Medidas (1..8): fila `.measure-row` con `<select>` columna (medidas + "Filas (*)" + dimensiones/pii solo para `count_distinct`), `<select>` agregación = `allowedAggs(col)`, etiqueta opcional.

**`SourcePicker.tsx`**:
```tsx
<select value={value} onChange={...}>
  <option value="">Elegí una fuente…</option>
  {domains.map(d => <optgroup key={d} label={d}>{tools.filter(...).map(t => {
     const av = sourceAvailability(t);
     return <option key={t.name} value={t.name} disabled={!av.selectable}>{t.name}{av.selectable ? "" : ` — ${av.reason}`}</option>;
  })}</optgroup>)}
</select>
```
Opción: ocultar las no seleccionables detrás de un checkbox "Mostrar no disponibles" (default oculto) para no saturar.

**`useSeriesPalette.ts`** — Recharts necesita colores concretos en atributos SVG; se resuelven las variables CSS en runtime y se re-resuelven al cambiar el esquema:

```ts
export function useSeriesPalette(): string[] {
  const read = () => {
    const cs = getComputedStyle(document.documentElement);
    return Array.from({ length: 8 }, (_, i) => cs.getPropertyValue(`--series-${i + 1}`).trim() || "#888888");
  };
  const [palette, setPalette] = useState<string[]>(read);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setPalette(read());
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return palette;
}
```

**`ChartView.tsx`** (default export para `React.lazy`):

```tsx
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatByUnit } from "../../lib/format";
import type { ChartModel } from "../../lib/pipeline/chartModel";
import { useSeriesPalette } from "./useSeriesPalette";

export default function ChartView({ model, active }: { model: ChartModel; active: boolean }) {
  const palette = useSeriesPalette();
  // Gotcha: con la pestaña oculta ResponsiveContainer mide 0×0. No se dibuja hasta que esté visible.
  if (!active) return <div className="chart-box" />;
  if (model.type === "table") return <ChartTable model={model} />;
  if (model.rows.length === 0 && !model.pie?.length) return <p className="muted empty">Sin datos en este período.</p>;

  const unitOf = (id: string) => model.series.find((s) => s.id === id)?.unit ?? null;
  const leftUnit = model.series.find((s) => s.axis === "left")?.unit ?? null;
  const rightUnit = model.series.find((s) => s.axis === "right")?.unit ?? null;
  const hasRight = model.series.some((s) => s.axis === "right");
  const axisTick = { fill: "var(--muted)", fontSize: 11 };
  const tooltip = (
    <Tooltip
      formatter={(v: unknown, _n: unknown, item: { dataKey?: unknown }) => formatByUnit(typeof v === "number" ? v : null, unitOf(String(item.dataKey)))}
      contentStyle={{ background: "var(--panel)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--text)" }}
    />
  );
  const yAxes = (
    <>
      <YAxis yAxisId="left" tick={axisTick} tickFormatter={(v: number) => formatByUnit(v, leftUnit)} width={64} />
      {hasRight && <YAxis yAxisId="right" orientation="right" tick={axisTick} tickFormatter={(v: number) => formatByUnit(v, rightUnit)} width={64} />}
    </>
  );

  return (
    <div className="chart-box">
      <ResponsiveContainer width="100%" height="100%" minWidth={240} debounce={50}>
        {model.type === "pie" ? (
          <PieChart>
            <Pie data={model.pie ?? []} dataKey="value" nameKey="label" outerRadius="80%" isAnimationActive={false}>
              {(model.pie ?? []).map((_, i) => <Cell key={i} fill={palette[i % palette.length]} />)}
            </Pie>
            {tooltip}
            <Legend />
          </PieChart>
        ) : model.type === "line" ? (
          <LineChart data={model.rows} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="label" tick={axisTick} />
            {yAxes}
            {tooltip}
            <Legend />
            {model.series.map((s) => (
              <Line key={s.id} yAxisId={s.axis} type="monotone" dataKey={s.id} name={s.label} stroke={palette[s.colorIndex]} dot={false} connectNulls={false} isAnimationActive={false} />
            ))}
          </LineChart>
        ) : (
          <BarChart data={model.rows} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="label" tick={axisTick} />
            {yAxes}
            {tooltip}
            <Legend />
            {model.series.map((s) => (
              <Bar key={s.id} yAxisId={s.axis} dataKey={s.id} name={s.label} fill={palette[s.colorIndex]} stackId={model.stacked ? s.axis : undefined} isAnimationActive={false} />
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
```
`ChartTable`: tabla `table.data` dentro de `.table-wrap` con columnas `label` + series; celdas con `formatByUnit`; `null` → "—". Nunca columnas PII (no existen: el pipeline no las convierte en series).

Si el tipado de `formatter` de Recharts 2.15 no calza exacto, tiparlo como `Formatter<ValueType, NameType>` importado de `recharts/types/component/DefaultTooltipContent` o castear el callback; no usar `any`.

### 4.18 Estilos (`web/src/styles.css`)

```css
:root {
  --series-1: #2563eb; --series-2: #d97706; --series-3: #059669; --series-4: #db2777;
  --series-5: #7c3aed; --series-6: #0891b2; --series-7: #dc2626; --series-8: #4b5563;
}
@media (prefers-color-scheme: dark) {
  :root {
    --series-1: #5b8cff; --series-2: #fbbf24; --series-3: #34d399; --series-4: #f472b6;
    --series-5: #a78bfa; --series-6: #22d3ee; --series-7: #f87171; --series-8: #9ca3af;
  }
}
.subnav { display: inline-flex; gap: 4px; margin-bottom: 12px; padding: 3px; border: 1px solid var(--border); border-radius: 8px; background: var(--panel); }
.subnav button { background: none; border: 0; padding: 5px 12px; border-radius: 6px; cursor: pointer; color: var(--muted); }
.subnav button[aria-selected="true"] { background: var(--accent); color: var(--accent-text); }
.board-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
.chart-box { width: 100%; min-width: 0; height: 280px; }
.warnings { margin: 8px 0 0; padding-left: 18px; font-size: 12px; color: var(--warn); }
.warnings li { margin: 2px 0; }
.editor { display: grid; gap: 12px; border: 1px solid var(--accent); }
.editor fieldset { border: 1px solid var(--border); border-radius: 8px; padding: 10px; margin: 0; }
.editor legend { font-size: 12px; font-weight: 600; color: var(--muted); padding: 0 4px; }
.source-card { border: 1px dashed var(--border); border-radius: 8px; padding: 10px; display: grid; gap: 8px; }
.measure-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 2fr) auto; gap: 6px; align-items: end; }
@media (max-width: 700px) { .measure-row { grid-template-columns: 1fr; } }
```
La paleta replica 1:1 las variables (validar contraste en oscuro con Thomas en L5). `.chart-box` con `min-width: 0` evita que el grid colapse el gráfico.

### 4.19 `web/vite.config.ts`

```ts
optimizeDeps: { include: ["react", "react-dom/client", "react/jsx-dev-runtime", "react-markdown", "remark-gfm", "recharts"] },
```
Si al arrancar `dev:web` aparece "Outdated Optimize Dep" con alguna dependencia transitiva, agregarla con la sintaxis `"recharts > <dep>"`. Instalar con `npm install recharts@~2.15.4` (tilde: se queda en 2.15.x; 3.x requiere peer `react-is` y cambia APIs).

---

## 5. Decisiones de diseño (tabla)

| # | Decisión | Alternativas descartadas | Tradeoff / por qué |
|---|---|---|---|
| 1 | Anotaciones con zod/v4 `.meta()` en el `outputSchema` | `_meta` de `registerTool` (Opción C); zod v3 (no emite keywords custom) | Firme (D1). El vínculo campo↔rol queda en el mismo nodo; v4 ya viene en zod 3.25.76 |
| 2 | `.meta()` después de `.nullable()`, antes de `.optional()`; el front igual mira la rama no-null | Meta en el tipo base (queda dentro del `anyOf`) | x-* a nivel de propiedad = recorrido simple; el `unwrap` tolera ambas posiciones |
| 3 | Todo campo `nullable().optional()` + `looseObject` | `z.union([real, stub, error])` | Unión complica el recorrido y el SDK; la rigurosidad se traslada a tests con fixtures reales |
| 4 | **Toda** tool registra `outputSchema` (opaco si no hay contrato) | Solo las contratadas | Uniformidad (`registerTool` siempre igual); el front distingue por `x-shape:"opaque"`; costo: algo más de JSON en `tools/list` |
| 5 | `structuredContent = JSON.parse(text)` | Pasar `result` crudo | Garantiza objeto idéntico al texto y sin `undefined` |
| 6 | Inyección `registerTools(server, call = callN8n)` | `mock.method(globalThis, "fetch")` | Seam explícito, tests deterministas sin red; cambio de firma retrocompatible |
| 7 | Contratos por dominio en `src/contracts/*` + `index.ts` | Todo en `outputContracts.ts`; campo `output` en `opsCatalog` | Evita archivo gigante y mezclar zod v3 (params) con v4 (salida) en la misma estructura |
| 8 | Fixtures de contrato en `src/` y el mock los importa | Test que importe `mock/fixtures.ts` | `rootDir: "src"` rompe typecheck si `src` importa `mock` |
| 9 | Banderas `x-flag:"partial"` + `x-flag-when` | Nombres hardcodeados (`truncado`, `pagina_completa`) | Cero heurística, escala a tools nuevas; un keyword con modificador cubre las 3 semánticas |
| 10 | Row sets anidados con columnas heredadas (`por_agente.agente`) | Solo row sets de primer nivel | Habilita `ai_runs.ultimas` por agente; costo: algo más de código en flatten (testeado) |
| 11 | `x-pii` → solo `count_distinct`, nunca llave ni tabla | Mostrar todo como hoy | Privacidad en tableros compartidos; `session_id` puede embeber teléfono |
| 12 | Tools que exigen args de cliente no se pueden elegir (`PII_ARG_NAMES`) | Permitir y avisar | La config se persiste y comparte: no guardar teléfonos/correos |
| 13 | Un `boards.json` + mutex + `version`/409 + `.bak` | Archivo por tablero; SQLite; "último gana" | Firme (D2/P4). Volumen bajo; migrable sin cambiar la API |
| 14 | Persistencia detrás de interfaz (`filePersistence`/`memoryPersistence`) | Store acoplado a `fs` | Tests de rutas sin disco; fallos de disco inyectables (`FsLike`) |
| 15 | Mutación sobre copia, se adopta solo si `save()` ok | Mutar estado y después guardar | Memoria nunca adelantada al archivo ante error de disco |
| 16 | `DELETE` exige `?version=N` | Borrar sin versión | Evita borrar un tablero que otro acaba de editar |
| 17 | Validación de tools `readOnly` al guardar, tolerante a MCP caído | Bloquear guardado si el MCP no responde | El servidor re-valida al ejecutar (`ToolService.call`); no frenar la edición por un MCP caído |
| 18 | Caché de lecturas en `ToolService` (30 s + dedupe en vuelo, no cachea `ok:false`) | Sin caché; caché por widget en servidor | Corta N×widgets llamadas idénticas; TTL corto evita datos viejos; afecta también al chat (aceptado) |
| 19 | `to` redondeado hacia arriba a la hora | Redondear al minuto; hacia abajo | Misma clave de caché en la hora y no pierde la última hora de datos |
| 20 | Bucketing por reloj local del string (sin `Date`), `Intl` solo para `Z` | `new Date(iso)` | `Date` aplica el huso del navegador; el string ya está en CDMX |
| 21 | Huecos `null` + relleno de buckets faltantes + `connectNulls={false}` | Rellenar con 0 | Firme (D7); 0 miente |
| 22 | IDs de serie `s<i>m<j>` | `alias.medida` | Recharts trata `.` en `dataKey` como ruta anidada |
| 23 | Colores resueltos en runtime desde `--series-*` | `fill="var(--series-1)"` en atributos SVG | Soporte de `var()` en atributos de presentación no es uniforme; runtime es seguro y respeta claro/oscuro |
| 24 | Recharts 2.15.x, `React.lazy`, `isAnimationActive={false}` | Recharts 3.x; carga estática | Firme (D5); lazy saca ~300 KB del bundle inicial; sin animación = sin parpadeo al refrescar |
| 25 | Gráfico solo se dibuja con `active` (tab visible) + `minWidth` | Siempre montado | `ResponsiveContainer` mide 0×0 en `hidden` |
| 26 | Pipeline orquestado por `computeWidget` puro | Lógica en el hook/componente | Todo testeable con `node:test` sin DOM |
| 27 | Tipos de tablero en `server/src/boardSchema.ts`, el front los importa con `export type` | Módulo `shared/`; import de runtime | Sigue el patrón existente de `web/src/lib/types.ts`; cero código de servidor en el bundle |

---

## 6. Estrategia de pruebas

Convenciones: `node:test` + `node:assert/strict`, títulos en español, fixtures inline o en `fixtures.ts` sin PII, sin frameworks de mock. No hay tests de componentes React (no hay jsdom/RTL): **toda** la lógica vive en `.ts` puros.

### Por lote (qué test rojo va primero)

| Lote | Primer test rojo | Resto de tests (en orden) |
|---|---|---|
| L0 | `MCP/src/outputContracts.test.ts` → "tools/list expone outputSchema con x-rows…" (falla: no existe `registerTool`/contrato) | — (es el spike que valida la hipótesis zod v4 + SDK) |
| L1 | `registerTools.test.ts` reescrito: "registra… con registerTool" (falla con `server.tool`) | handler/structuredContent; `toCallToolResult`; luego `contracts.test.ts`: exhaustividad → fixtures → sin `additionalProperties:false` → x-* válidos → EDGE_DATA → forma rota no valida; luego los otros tests de `outputContracts.test.ts` |
| L2 | `tools.test.ts`: "parseToolResult prefiere structuredContent" | "con isError fuerza ok:false"; "structuredContent no-envelope cae al texto"; "toToolInfo copia outputSchema"; "sin outputSchema queda undefined"; `widgetViews.test.ts`: "SLA_BREACHED → Vencido"; integración: "handoff_rate trae outputSchema con por_dia" (en `mcpGateway.integration.test.ts`, mismo skip que los demás si no está el repo MCP) |
| L3 | `schemaWalk.test.ts`: "extrae row sets de handoff_rate (record resumen + 3 mapas)" | ver lista abajo |
| L4 | `boardSchema.test.ts`: "rechaza 7 fuentes" | boardStore → rutas → config → toolService caché |
| L5 | `format.test.ts`: "formatByUnit" (única lógica nueva fuera del pipeline) | Verificación manual guiada (abajo) |
| L6 | Por cada tool nueva: fixture en `CONTRACT_FIXTURES` → `contracts.test.ts` falla ("sin fixtures"/"no está en OUTPUT_CONTRACTS") → contrato | Se quita de `OPAQUE_TOOLS` |

### L3 — casos mínimos por módulo (`web/src/lib/pipeline/*.test.ts`)

- `schemaWalk`: handoff_rate → ids `resumen` (record, path `data`), `por_intencion_inicial`, `por_dia` (key `dia` time/day), `motivos_de_derivacion` (columna `valor` count); latency → columna `respuesta_por_mensaje.p50_s` (unit s, additive false); ai_runs → `data.por_agente[].ultimas` con columna heredada `por_agente.agente`; `x-flag` no aparece como columna; schema sin `data`/opaco → `[]`; nodo con `type:["number","null"]`; `.meta` dentro del `anyOf` (posición alternativa) también se lee. `collectFlags` de pipeline_stats → `{path:["data","pagina_completa"], when:false}`. `sourceAvailability`: escritura, async, sin outputSchema, opaco, `required:["phone"]`, ok.
- `flatten`: mapa `por_dia` desordenado → 2 filas con `dia`; `amount:"1500.50"` → 1500.5; `null` preservado (nunca 0); mapa escalar → `valor`; anidado `por_agente[].ultimas` hereda `por_agente.agente`; STUB/`{}` → `[]`; record → 1 fila.
- `timeBuckets`: `"2026-10-01T23:30:00-06:00"` día → `"2026-10-01"` (no se corre a UTC); hora → `"2026-10-01T23"`; `"2026-10-01"` con grano hour → null; semana de un domingo → lunes anterior; `Z` → convertido a CDMX; `effectiveGrain("hour","day")="day"`; `nextBucket` cruza fin de mes/año; `fillBuckets` rellena y respeta `max`.
- `aggregate`: sum/avg/min/max/count/count_distinct; columna toda null → `null` (sum) y `0` (count col); `count "*"`; `nullKeys`; `multiRow`. `allowedAggs`: pct no ofrece sum; dimensión solo count/count_distinct.
- `pivotScalars`: funnel → 3 claves con etiquetas, valores numéricos, no-número → null.
- `partial`: `muestra.parcial` dentro de items (`[]`), `pagina_completa:false`, `next_cursor` no-null, nada → false.
- `join`: 3 fuentes con huecos → nulls; orden temporal ascendente desde claves desordenadas; dimensión ordenada por 1.ª serie; `overlap:false` con claves disjuntas; `fillTimeGaps` inserta días faltantes.
- `chartModel`: 2 unidades → eje derecho; 3 unidades → `mixed_units`; torta con 12 categorías count → 8 con "Otros"; torta de pct → sin "Otros"; `dimensionLabel` (`SLA_BREACHED`, `__null__`).
- `validateWidget`: sum sobre pct → error; dimensión pii → error; rowSet inexistente → error; measure join con array → error; arg requerido faltante; `x-requires-one-of`.
- `args`: `roundedLastDays` con `now=10:20Z` → `to=11:00Z`, con `now=10:00Z` exacto → `to=10:00Z`; `buildSourceArgs` agrega from/to solo si el schema los declara.
- `runWidget.computeWidget` (integración pura): handoff_rate `por_dia` (avg tasa_pct) × errors_list `errores` (count por `inicio`) × deliveries_list `entregas` (count) por día → 3 series, huecos null, avisos `partial` (deliveries `truncado:true`); fuente con `status:"error"` → aviso y las otras dibujan; STUB → `source_stub`; intents_distribution con `periodo` UTC → `tz_utc` + `null_keys_dropped` (periodo null); join `measure` funnel × error_rate.

Fixtures del front (`web/src/lib/pipeline/fixtures.ts`): JSON Schema **literal** de las tools usadas, escrito tal como lo emite zod v4 (propiedad = `{ anyOf:[{...},{type:"null"}], "x-role":... }`), más datos sintéticos de live-shapes. Ejemplo:

```ts
export const handoffRateSchema = {
  type: "object", "x-contract": "anepsa/v1",
  properties: {
    ok: { type: "boolean" },
    data: {
      type: "object", additionalProperties: {}, "x-rows": { id: "resumen", label: "Resumen", kind: "record" },
      properties: {
        sesiones: { anyOf: [{ type: "number" }, { type: "null" }], "x-role": "measure", "x-unit": "count", "x-agg-default": "sum", "x-additive": true },
        tasa_derivacion_pct: { anyOf: [{ type: "number" }, { type: "null" }], "x-role": "measure", "x-unit": "pct", "x-agg-default": "avg", "x-additive": false },
        por_dia: {
          anyOf: [{ type: "object", propertyNames: { type: "string" }, additionalProperties: {
            type: "object", additionalProperties: {},
            properties: { sesiones: { anyOf: [{ type: "number" }, { type: "null" }], "x-role": "measure", "x-unit": "count", "x-agg-default": "sum", "x-additive": true },
                          tasa_pct: { anyOf: [{ type: "number" }, { type: "null" }], "x-role": "measure", "x-unit": "pct", "x-agg-default": "avg", "x-additive": false } } } },
            { type: "null" }],
          "x-rows": { id: "por_dia", label: "Por día", kind: "map" }, "x-key": { name: "dia", role: "time", grain: "day", tz: "cdmx" },
        },
      },
    },
  },
} as const;
```
Para evitar deriva entre este literal y el MCP real: el test de integración de L2 (`mcpGateway.integration.test.ts`) importa `extractRowSets` de `../../web/src/lib/pipeline/schemaWalk` y verifica que el `outputSchema` REAL de `obs__metrics_handoff_rate` produce los mismos ids de row set que el fixture.

### L4 — servidor

- `boardSchema.test.ts`: >6 fuentes, >50 widgets, alias repetido, `"*"` con sum, `from` en args, args >4000 chars, `join.time` sin `timeColumn` → inválidos; ejemplo de §3.4 → válido.
- `boardStore.test.ts` (con `memoryPersistence` y con `filePersistence` sobre `fs.mkdtemp(join(tmpdir(), "boards-"))`, limpiando en `after` con `rm(dir,{recursive:true,force:true})`):
  - create → version 1; update con baseVersion correcto → version 2; con viejo → `conflict` con el tablero actual; remove con versión vieja → conflict; not_found.
  - Límite de 100 tableros → `limit`.
  - Persistencia real: create + nueva instancia sobre el mismo dir → lo lee (sobrevive reinicio).
  - `.bak`: tras 2 escrituras existe `boards.json.bak` con el contenido anterior.
  - **Atomicidad**: `FsLike` falso cuyo `rename` lanza `EIO` → `create` rechaza, `boards.json` intacto, tmp borrado, y `list()` NO incluye el tablero (estado no adelantado).
  - Reintento Windows: `rename` lanza `EPERM` 2 veces y después ok → éxito (con `baseMs` chico vía `withRetry` directo).
  - Corrupto: escribir `"{no json"` → `list()` = `[]`, existe `boards.corrupt-*.json`, `log` llamado sin contenido del archivo.
  - Mutex: 20 `update` concurrentes con la misma baseVersion → exactamente 1 ok y 19 conflict.
- `boardsRoutes.test.ts` (`createApp` con `memoryPersistence`, `TOKEN` y gateway falso como `app.test.ts`): 401 sin token en las 5 rutas; POST 201; POST con tool de escritura → 400 `invalid_tool`; POST inválido → 400 `invalid_body` con `message`; GET :id 404; PUT 409 `version_conflict` con `board`; DELETE sin `version` → 400; DELETE ok; store que lanza → 500 `storage_error`.
- `config.test.ts`: `dataDir` default `./data` y desde `DASHBOARD_DATA_DIR`.
- `toolService.test.ts`: dos `call` idénticos concurrentes → 1 llamada al gateway; tras TTL → 2; `ok:false` no se cachea; `readCacheTtlMs:0` desactiva; escrituras nunca pasan por caché.

### MCP — agregar archivos a `npm test`

Editar `MCP/package.json` línea `"test"` agregando `src/outputContracts.test.ts src/contracts/contracts.test.ts` (ver §2.13). Checklist de cada PR del MCP: "¿todo `*.test.ts` nuevo figura en la línea `test`?". Comprobación sin bash: `Glob("src/**/*.test.ts")` vs la línea.

### Qué NO se testea y por qué

- Componentes React (`BoardsView`, `WidgetEditor`, `ChartView`, hooks): no hay entorno DOM; se mantienen finos y se verifican a mano en L5.
- Render de Recharts / colores: visual; se valida con Thomas en `npm run dev:web`.
- n8n real: los contratos se prueban con fixtures sintéticos derivados de live-shapes; no se llama a producción desde tests.
- `httpServer.ts` del MCP: ya lo cubre el test de integración del dashboard (proceso hijo).
- Rendimiento de la caché bajo carga: fuera de alcance; el TTL es configurable.

### Verificación manual L5 (con Thomas, `npm run dev:server` + `npm run dev:web`, MCP en `dev:http` contra el mock o producción en rama)

1. Datos → "Mis tableros" → crear "Prueba".
2. Agregar widget línea, llave día, fuentes: handoff_rate `por_dia` (avg tasa_pct) + errors_list `errores` (count por `inicio`) + deliveries `entregas` (count). Probar → 3 series, huecos sin línea, avisos visibles.
3. Guardar, recargar la página, abrir en otro navegador con el mismo token → mismo tablero.
4. Editar en dos pestañas → la segunda en guardar ve el banner de conflicto.
5. SourcePicker: STUB/opacas/escrituras deshabilitadas con motivo.
6. Cambiar a pestaña Chat y volver → gráfico se ve (sin 0×0), sin pantalla en blanco ni "Outdated Optimize Dep".
7. Modo oscuro del SO → paleta oscura.

---

## 7. Migración, compatibilidad, rollback, errores y casos borde

### Compatibilidad

| Combinación | Comportamiento |
|---|---|
| MCP nuevo + DASH viejo | DASH ignora `outputSchema`/`structuredContent` y sigue parseando `content[0].text` (idéntico a hoy). Chat IA igual. |
| MCP viejo + DASH nuevo | `ToolInfo.outputSchema` ausente → todas "Esta tool aún no declara contrato" en el constructor; `parseToolResult` cae al texto; los 14 widgets intactos. |
| `boards.json` ausente | Arranca vacío; se crea en la 1.ª escritura (`mkdir -p`). |
| `schemaVersion` futuro (≠1) | `boardsFileSchema` falla → se trata como corrupto (apartado, no pisado). Migraciones futuras: agregar `schemaVersion: 2` con función `migrate(v1)` antes del parse. |
| Contrato de una tool cambia y un widget apunta a un `rowSet`/columna que ya no existe | `computeWidget` emite `contract_changed` / `validateWidget` lo marca al editar; el tablero no se rompe. |

Migración de datos: ninguna (feature nueva). SDK: subir pisos (`^1.30.0`/`^1.31.0`) no cambia lo instalado (1.30.0/1.31.0).

### Rollback

- **MCP**: `git revert` del merge en `main` → redeploy automático. `content[0].text` nunca cambió.
- **DASH server**: revert; `data/boards.json` queda en disco sin efecto. Restaurar datos: copiar `boards.json.bak` sobre `boards.json` con el server detenido.
- **DASH web**: revert de L5; quitar `recharts` de `package.json` y de `optimizeDeps`.

### Manejo de errores

| Situación | Dónde | Resultado |
|---|---|---|
| STUB / `{}` / `{error}` / `{found:false}` con `ok:true` | MCP valida (schema permisivo) | Sale `ok:true`; el front avisa `source_stub` / `source_empty` / `source_error` |
| Forma que viola el contrato (ej. `por_dia` string) | SDK del MCP | `isError:true` "Output validation error…" → DASH `ok:false` → aviso `source_error` en esa fuente |
| Fuente falla (red, 502, ok:false) | `useWidgetData` | Solo esa fuente vacía con aviso; el resto se dibuja |
| Todas las fuentes vacías | `ChartView` | "Sin datos en este período." + avisos |
| Error de disco al guardar | `BoardStore` → 500 `storage_error` | Front: banner `.bad`, estado local sin cambios; archivo y `.bak` intactos |
| Conflicto de versión | 409 | Front reemplaza por la versión del servidor + banner |
| Catálogo `stale` | `ToolService.call` | Lecturas piden aprobación (comportamiento actual) → `useWidgetData` lo trata como error de fuente ("la tool no devolvió una lectura") |
| MCP caído al guardar tablero | `invalidTools` | No bloquea el guardado |

### Casos borde (checklist para tasks/apply)

- `por_dia` desordenado → orden por clave en `outerJoin` (time).
- `amount` string (deals, L6) → `measureString` + `toMeasure`.
- `intencion:null` → `NULL_KEY` → "Sin dato" (no se descarta en dimensión).
- `periodo:null` (intents sin `group_by`) en join temporal → `null_keys_dropped`.
- `periodo` UTC / `sentiment_trend` UTC → `tz_utc`; cruce UTC×CDMX → `tz_mixed`.
- Tasas: `sum` prohibido; `avg` multi-fila → `approx_avg`; torta de tasas sin "Otros".
- `pagina_completa:false`, `truncado:true`, `muestra.parcial:true`, `next_cursor` → `partial`.
- Claves de `por_workflow` con `|`/`·` y `errores_modelo_principal` con textos largos: son strings de categoría; la etiqueta del eje se trunca por CSS/Recharts (`tick` con ancho) — no se transforman.
- Claves de `por_etapa` numéricas de HubSpot: se muestran tal cual (`dimensionLabel` no las toca); `stageLabel` del widget viejo queda para otra iteración.
- Grano `hour` sobre fecha sin hora → `null` + aviso.
- Fuente con 0 filas → `source_empty`; join sin solapamiento → `no_overlap`.
- `crypto.randomUUID` no disponible (HTTP no-localhost) → fallback en `newId`.
- Pestaña oculta → `active=false` no dibuja.
- `structuredContent` presente pero no-envelope (otro servidor MCP) → cae al texto.
- 409 al borrar → banner y recarga.

---

## 8. Orden de implementación (lotes L0–L6)

Cada lote termina con **checkpoint**: `npm test` + `npm run typecheck` verdes en el repo tocado (sin build). DASH: correr en la raíz de `Dashboard-MCP`. MCP: en la raíz de `MCP`, en la rama.

| Lote | Repo | Pasos | Depende de | Checkpoint / aceptación |
|---|---|---|---|---|
| **L0** | MCP | 1) `git switch -c feat/output-contracts`. 2) `package.json`: SDK `^1.30.0`, sumar los 2 tests a la línea `test`. 3) Crear `src/contracts/fixtures.ts` con `EDGE_DATA` + fixture de handoff_rate. 4) Escribir `src/outputContracts.test.ts` (rojo). | live-shapes ✔ | Test rojo por la razón correcta (falta `registerTool`/contrato). Si tras L1 el `x-*` no aparece → parar y avisar |
| **L1** | MCP | 1) `outputContracts.ts`. 2) `contracts/shared.ts`, contratos de las 10 tools, `index.ts` con `OPAQUE_TOOLS` completo. 3) Reescribir `registerTools.test.ts` (rojo) → migrar `registerTools.ts`. 4) `contracts.test.ts` (rojo) → completar fixtures de las 10. 5) `outputContracts.test.ts` verde. 6) Alinear `mock/fixtures.ts`. | L0 | MCP: test+typecheck verdes. DASH (sin cambios aún): `npm test` verde contra el MCP de la rama (integración spawnea `../MCP`) |
| **L2** | DASH | 1) Tests rojos en `tools.test.ts` → `tools.ts`. 2) `widgetViews` `SLA_BREACHED` (test → fix). 3) Test de integración cruzado (puede quedar rojo hasta L3 por importar `schemaWalk`: si es así, agregarlo en L3). 4) SDK `^1.31.0`. | L1 (tolera MCP viejo) | DASH test+typecheck verdes; app funciona igual con MCP viejo |
| **L3** | DASH web | TDD estricto en este orden: `types` → `schemaWalk` → `flatten` → `timeBuckets` → `aggregate` → `pivotScalars` → `partial` → `join` → `warnings` → `chartModel` → `args` → `validateWidget` → `runWidget`; `format.formatByUnit`. Requiere tipos de `boardSchema` → crear primero `server/src/boardSchema.ts` (solo schema+tipos, con su test) | L1 (formas), L4.1 (`boardSchema`) | Todos los casos de §6/L3 verdes; typecheck verde |
| **L4** | DASH server | 1) `boardSchema` (+test) si no se hizo en L3. 2) `boardStore` (+test). 3) `config` `dataDir` (+test). 4) Rutas en `app.ts` + `boardsRoutes.test.ts`; actualizar `setup()` de `app.test.ts`. 5) `index.ts`. 6) Caché en `toolService` (+tests). 7) `.gitignore`, `env.example`, README. | — (paralelo a L3) | 401/400/404/409/500 probados; atomicidad, `.bak`, corrupto, mutex probados |
| **L5** | DASH web | 1) `npm install recharts@~2.15.4`; `optimizeDeps`. 2) `styles.css`. 3) `boardsApi.ts`, `types.ts`. 4) `useSeriesPalette`, `ChartView`, `useWidgetData`, `SourcePicker`, `SourceEditor`, `WidgetEditor`, `BoardWidgetCard`, `BoardsView`. 5) `DataView` sub-vista + `App` `active`. | L2, L3, L4 | test+typecheck verdes; verificación manual §6 con Thomas |
| **L6** | MCP | Tandas por dominio (prioridad: `handoffs_sentiment_trend` (x-tz utc), `sessions_list`, `crm__tickets_list`, `crm__deals_list` (`amount` → `measureString("mxn")`, `next_cursor` → `flag.cursor()`), `handoffs_list`/`handoffs_stats`/`handoffs_error_rate`, `intakes_*` (`expediente` → sin rol/PII, `faltantes` sin rol), `crm__contacts_*_list`, `jira__issues_search`). Por cada tool: fixture → test rojo → contrato → sacar de `OPAQUE_TOOLS`. `intakes_checklist`/`contacts_summary`: `x-requires-one-of` en `envelope(..., {"x-requires-one-of":[["session_id","phone"]]})` | L1; forma real por tool (resondear las vacías) | Opacas restantes = solo `stub`/`txt`/`reg` justificadas |

Merge del MCP a `main`: solo con L1 completo, revisado por Claude y con Thomas avisado (dispara deploy). L6 en PRs posteriores desde la misma convención de rama.

---

## 9. Preguntas abiertas

- [ ] (No bloquea) ¿`session_id` con `x-pii:true` es demasiado conservador? Si n8n garantiza que no embebe el teléfono, se puede bajar a dimensión normal (útil para tablas de sesiones). Default del diseño: PII.
- [ ] (No bloquea) Re-bucketizar todas las fuentes al grano más grueso cuando una fuerza `grain_too_fine` (recomendado hacerlo en L3, ver §4.14).
- [ ] (No bloquea, L6) Formas de items no observadas (misroutes, handoffs_stats, faq, sentiment_trend vacíos en la muestra): resondear con otro rango antes de contratar.
