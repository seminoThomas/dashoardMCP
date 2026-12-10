# Tareas: widget-builder (constructor de gráficos en "Datos")

Fecha: 2026-10-04 · Store: openspec · Engram: `dashboard-mcp` / `sdd/widget-builder/tasks`
Insumos (leer en este orden): `proposal.md` → `specs/*/spec.md` (6) → `design.md` → `live-shapes.md` → `exploration.md` (misma carpeta).
Repos: **DASH** = `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP` · **MCP** = `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`.
Lo ejecuta DeepSeek **sin contexto previo**: cada tarea es autosuficiente. Si algo no cierra, **parar y reportar** (ver `HANDOFF-DEEPSEEK.md`).

---

## 0. Resumen

Se construye un constructor de gráficos en la vista **Datos** (sub-vista "Mis tableros"): tableros compartidos y persistentes (JSON en el servidor del Dashboard) con widgets que cruzan **N fuentes** (tool × tool × … × llave: tiempo con grano hora/día/semana, o una dimensión), con huecos en `null` (nunca 0), avisos explícitos y gráficos Recharts (barras, líneas, torta, tabla).
Para que el front no adivine, **cada tool del MCP declara `outputSchema`** (zod/v4 + `.meta({"x-role",…})`) y devuelve `structuredContent`. El pipeline (extraer row sets → aplanar → bucketizar → agregar → join → modelo de gráfico) es **puro**, con Strict TDD.

| Lote | Repo | Tareas | Qué entrega |
|---|---|---|---|
| L0 | MCP | 4 | Rama, piso SDK, test trazador zod/v4, resolución 81 vs 82 |
| L1 | MCP | 17 | Helpers de contrato, 10 contratos, opacas (72), `registerTool` + `structuredContent`, mock alineado |
| L2 | DASH | 5 | `ToolInfo.outputSchema`, `parseToolResult`, piso SDK |
| L3 | DASH | 26 | `boardSchema` (tipos) + pipeline puro completo + `roundedRange` + `SLA_BREACHED` |
| L4 | DASH | 10 | `BoardStore`, rutas `/api/boards*`, `dataDir`, caché de lecturas |
| L5 | DASH | 15 | Recharts, editor, `ChartView`, sub-vista, verificación manual con Thomas |
| L6 | MCP | 12 | Contratos del resto de lecturas (tandas), cierre de exhaustividad |
| **Total** | | **89** | |

**Orden de ejecución (obligatorio):** `L0 → L1 → L2 → L3 → L4 → L5 → L6`. (L3 y L4 son independientes salvo que **L3-01/L3-02 crean `boardSchema.ts`** antes que nada del front; L5 necesita L2+L3+L4.) Al final de **cada lote hay un PUNTO DE PARADA** con checklist de revisión: se frena y se espera revisión humana/Claude.

---

## 1. Convenciones (innegociables)

1. **Strict TDD**: por cada tarea → **RED** (escribir el test, correrlo, ver que falla *por la razón correcta*) → **GREEN** (implementación mínima) → **REFACTOR** (limpiar sin cambiar comportamiento). Nunca implementar antes del test.
2. **Checkpoint** de cada tarea = `npm test` **y** `npm run typecheck` en el repo tocado (en la raíz del repo). Para iterar rápido: `npx tsx --test <archivo>` (MCP: `src/x.test.ts`; DASH: `server/src/x.test.ts` o `web/src/lib/x.test.ts`). **Nunca** `npm run build` ni `tsc` que emita ni `vite build`.
3. **Commits**: conventional commits en español o inglés (`feat(mcp): …`, `test(web): …`, `fix(server): …`), **sin** `Co-Authored-By` ni atribución de IA. Un commit por tarea o por grupo lógico (tareas hermanas A/B pueden ir juntas si ambas pasan el checkpoint).
4. **Ramas**: MCP → **`feat/output-contracts`** (NUNCA `main`: el push a `main` deploya a producción). DASH → **`feat/widget-builder`** (nunca `main`). No hacer `push` salvo que Thomas lo pida; no mergear.
5. **No tocar** `.env` (ni leerlo ni escribirlo). **No** imprimir ni guardar secretos ni datos personales. Fixtures sintéticos: teléfonos `"+520000000001"`, sesiones `"sesion-0001"`, nombres `"Asesor A"`.
6. **No llamar a producción** (n8n / `mcpbot.anepsa.com.mx`) sin permiso explícito de Thomas en el chat (solo la tarea L6-01 lo prevé).
7. **Imports**: MCP usa `./x.js` (NodeNext). DASH server usa `./x.js`. DASH web usa `./x` **sin extensión**.
8. **Lista explícita de `npm test` del MCP**: `MCP/package.json` línea `"test"` enumera archivos a mano. **Cada archivo de test nuevo se agrega a esa línea en la misma tarea que lo crea** (el test guardián de L0-02 lo exige). DASH usa glob: no hace falta.
9. **MCP `rootDir`**: `MCP/tsconfig.json` tiene `rootDir:"src"` e `include:["src/**/*.ts"]`. Un archivo de `src/` que importe `../mock/...` rompe `npm run typecheck` (TS6059). Los fixtures de contrato viven en `src/contracts/fixtures.ts`; **el mock importa de `src/`, nunca al revés**. Los tests del mock viven en `MCP/mock/*.test.ts` (fuera de `include`: se ejecutan con `tsx` pero no se tipan con `tsc`).
10. **Variables de entorno en tests del MCP que importan `registerTools`**: setear `process.env.N8N_BASE_URL ??= "http://127.0.0.1:1"` y `process.env.N8N_MCP_KEY ??= "test-key"` ANTES de `await import("./registerTools.js")` (patrón de `registerTools.test.ts`).
11. **zod**: MCP usa **`import { z } from "zod/v4"`** solo en `outputContracts.ts` y `src/contracts/*` (y tests de contrato); `opsCatalog.ts` sigue en zod v3 (`"zod"`) y **no se toca**. DASH server usa **zod v3** (`import { z } from "zod"`) en `boardSchema.ts`.
12. **Recharts `dataKey`**: nunca con punto (Recharts lo trata como ruta anidada). Las claves de serie salen de `seriesKey(alias, path)` (puntos → `_`).
13. **Textos de avisos y mensajes de error son contrato** (los tests los comparan literalmente): copiarlos exactos desde las specs.
14. Si un test **trazador** falla, o la documentación se contradice de una forma no cubierta por la sección 2 → **PARAR y reportar** (no improvisar).

### Cómo marcar tareas hechas
Cada tarea empieza con `#### [ ] ID — título`. Al terminarla (checkpoint verde + commit) cambiá `[ ]` por `[x]` **en este archivo** (`tasks.md`) y recién después seguí. No marques una tarea con tests rojos.

### Plantilla de cada tarea
`Repo/rama · Cubre · Depende de · Archivos · RED · GREEN · Aceptación · Checkpoint · Gotchas · Commit`.

---

## 2. Reconciliaciones (auditoría spec ↔ diseño)

**Regla (decisión de Thomas):** la **SPEC** manda en lo **observable** (códigos HTTP, mensajes de error, claves JSON, anotaciones `x-*`, textos de avisos, firmas que las specs ejercitan con escenarios); el **DISEÑO** manda en la **implementación interna**. Donde la regla no alcanza → sección 3. **Estas filas son la verdad operativa: las tareas ya las reflejan. Si al leer `design.md` ves algo distinto, gana la columna "Se implementa".**

### 2.1 MCP

| ID | Tema | Spec dice | Design dice | **Se implementa** |
|---|---|---|---|---|
| R-01 | API de helpers | `outputContracts.ts` exporta funciones planas: `time, dimension, measure, measureFromString, partialFlag, rowsArray, rowsMap, rowsRecord, obj, requiresOneOf, envelope, opaqueContract, pii, UNITS` | Namespaces `role.*`, `cell.*`, `flag.*`, `dataObject`, `opaqueEnvelope`, `text` | **Spec** (funciones planas). `text()`, `rango()`, `statsS()`, `muestra()`, `sessionRow()`, `piiText()` viven en `src/contracts/shared.ts` |
| R-02 | `x-key` | `{name, "x-role", "x-grain"?, "x-tz"?}` | `{name, role, grain?, tz?}` | **Spec**. El front lee `x-key["x-role"]`, `["x-grain"]`, `["x-tz"]` |
| R-03 | `x-rows` | `{id, label}` (sin `kind`) | `{id, label, kind}` | **Spec**: sin `kind`. El front **deriva** el tipo: array → `type:"array"`; mapa → `additionalProperties` objeto **y** `x-key`; record → objeto con `properties` |
| R-04 | Flag parcial | `x-flag:"partial"` + `x-partial-when` | `x-flag-when` | **Spec** `x-partial-when`; solo se emite cuando el valor **no** es `true` (default) |
| R-05 | Meta de medidas/tiempo | `measure("count")` NO emite `x-additive` ni `x-agg-default`; `time()` sin `tz` NO emite `x-tz` (ausente = cdmx) | Siempre emite `x-agg-default`, `x-additive`, `x-tz` | **Spec**: `x-additive:false` solo si no aditiva; `x-agg-default` solo si se pasó `agg`; `x-tz` solo si se pasó `tz`. Aditividad por defecto: `count` y `mxn` aditivas; resto no. Los contratos pasan `agg`/`additive` explícitos donde la spec lo indica |
| R-06 | `.nullish()` | Helpers devuelven `nullish` + `.meta()` | `.nullable().meta(M).optional()` | Semánticamente igual: se compone **`.nullable().meta(M).optional()`** (así `x-*` queda a nivel de propiedad). El test trazador documenta dónde cae la meta; el extractor del front acepta propiedad **o** rama `anyOf` |
| R-07 | Row sets anidados | `ultimas` y `errores_modelo_principal` **sin** `x-rows`; no se desciende dentro de array/map; `rowSet` persistido `^data(\.\w+)*$` (sin `[]`/`{}`) | Row sets anidados con columnas heredadas (`data.por_agente[].ultimas`) | **Spec**: NO hay row sets anidados ni columnas heredadas ni segmentos `[]`/`{}` en `rowSet` |
| R-08 | Ids/labels de row sets | sessions_active: solo `items`; intents: `items`; pipeline: `por_etapa` + `por_moneda` (→`data.deals_por_moneda`); funnel: record `funnel` ("Embudo"); response_time: record `tiempos`; handoff_rate: record `resumen` + `por_dia`, `por_intencion_inicial`, `motivos` (→`data.motivos_de_derivacion`); errors: `errores`+`por_workflow`; deliveries: `entregas`+`por_accion`+`por_desenlace`; latency: `respuesta_por_mensaje`+`por_ruta`; ai_runs: `por_agente` | Además records `resumen` en sessions_active/errors/deliveries/pipeline y ids `embudo`, `deals_por_moneda`, `por_intencion_inicial`… | **Spec** (tabla MOC-05). Labels no fijados por la spec: usar los de `design.md §2.5` |
| R-09 | `x-contract` | No está en el vocabulario cerrado | Raíz con `"x-contract":"anepsa/v1"` | **No se emite** (vocabulario cerrado). Raíz solo lleva `x-shape` / `x-requires-one-of` cuando corresponde |
| R-10 | Opacas | `OPAQUE_TOOLS: Record<string,string>` (motivo = string no vacío: `"pendiente L6"`, `"STUB: n8n no implementó la op"`, `"TXT: catálogo sin sentido de gráfico"`, `"forma no observada"`); `outputSchemaFor` **lanza** `Error("Tool desconocida: <name>")` si no está en el catálogo; escrituras usan `opaqueContract` implícito y no figuran en `OPAQUE_TOOLS` | `Map` con motivos `stub/txt/reg/pendiente-L6`; `outputSchemaFor` devuelve opaco para cualquier nombre | **Spec**. Registros únicos (`*_get`, etc.) usan motivo `"TXT: registro único que requiere id (sin sentido de gráfico)"` (empieza con `TXT:` para cumplir el cierre de L6) |
| R-11 | Ubicación de tablas | Spec lista `OUTPUT_CONTRACTS/OPAQUE_TOOLS/outputSchemaFor` junto a los helpers | En `contracts/index.ts` | **Design**: `src/contracts/index.ts` (evita ciclo ESM `outputContracts → contracts/* → outputContracts`). `outputContracts.ts` **no** las reexporta |
| R-12 | `session_id` | Spec lista `session_id` como dimensión (sin pii) | `x-pii:true` | **Decisión de Thomas**: `session_id` lleva `x-pii:true` (sigue `x-role:"dimension"`; solo `count_distinct`) |
| R-13 | Cantidad de lecturas | Diseño §2.6 dice "81 − 10 = 71 opacas" | — | Verificado en `readOnlyOps.ts`: **82** lecturas (95 tools − 13 escrituras). Las "81" de `live-shapes.md` son lecturas **no asíncronas** (la 82.ª es `vehicles__vehicles_market_range`, `async`). Opacas en L1 = **72**. (`exploration.md` decía 69: desactualizado) |
| R-14 | `structuredContent` | "MISMO objeto que se serializó" | `JSON.parse(text)` | **Design** (`JSON.parse(text)`): equivalente profundo garantizado y sin claves `undefined` (por `InMemoryTransport` no hay serialización) |
| R-15 | Firma `registerTools` | `registerTools(server)` | `registerTools(server, call = callN8n)` | **Design**: 2.º parámetro opcional (retrocompatible); necesario para los escenarios con `callN8n` falso |
| R-16 | Primer test | MOC-02 en `outputContracts.test.ts` con helpers | Primer rojo en `outputContracts.test.ts` | Dos pasos: **L0-03** test trazador *puro zod/v4* en archivo propio (`src/zodV4Tracer.test.ts`, no depende de código nuestro: si falla, es la hipótesis); **L1-03** MOC-02 con helpers en `outputContracts.test.ts` |
| R-17 | Test de fixtures del mock | Test valida `fixtures["crm.pipeline.stats"]({})` | Test que importe `mock/` rompe `rootDir` | **Ambos**: test en `MCP/mock/fixtures.test.ts` (fuera de `src`), agregado a `npm test` |
| R-18 | `EDGE_DATA` | STUB, error, `{found:false}`, `{}`, `null` y `data` ausente | solo 4 casos | **Spec** (se agregan `null` y ausente) |
| R-19 | Tool sin params en MTR-01 | Escenario "tool sin params omite inputSchema" usa `conversations.sessions.active` | — | **Error de la spec**: `sessions.active` SÍ tiene params (`hours`, ver `opsCatalog.ts`). Se prueba con una op con `params: {}` real: **`crm__owners_list`** (también `faq__faq_coverage`, `plates__plates_catalog`, `vehicles__vehicles_purposes`). El comportamiento exigido (omitir `inputSchema`) no cambia |

### 2.2 DASH server

| ID | Tema | Spec dice | Design dice | **Se implementa** |
|---|---|---|---|---|
| R-20 | `toToolInfo` | Copia `outputSchema` solo si es objeto plano; si no, clave ausente | `tool.outputSchema ? …` | **Spec** |
| R-21 | Caché | `readCacheTtlMs:0` desactiva caché **pero no el dedupe en vuelo**; `readCacheMax` configurable (def. 200); clave con orden de claves ignorado | `ttl<=0` evita todo; constante 200; `hashArgs` | **Spec**. Clave `${name}:${hashArgs(args)}` (`hashArgs` ya canonicaliza → equivale a `stableStringify`). TTL medido desde que **resuelve** |
| R-22 | Formato del tablero | `key` (`{kind:"time",grain}`/`{kind:"dimension",by}`), `chart` string, medidas `{path,agg,label?}`, fuente `{alias,tool,args,rowSet,keyPath?,unpivot?,measures}`, `layout{order,span}`, ids `w_`+8hex / `b_`+8hex **asignados por el servidor** | `join{kind}` (+`measure`), `chart{type,stacked,topN}`, medidas `{column,…}`, `timeColumn/dimensionColumn`, `label` de fuente, ids `[a-z]_[a-z0-9]{6,32}` del cliente | **Spec** (todo). Sin `newId` en el cliente |
| R-23 | Límites | `maxBoards 100, maxWidgetsPerBoard 50, maxSourcesPerWidget 6, maxMeasuresPerSource 12, maxNameLen 80, maxTitleLen 120, maxLabelLen 80, maxArgsBytes 4096, maxBodyBytes 262144`; alias `^[a-z][a-z0-9_]{0,11}$` | measures 8, name 120, alias 16 | **Spec** |
| R-24 | Rutas | `GET /api/boards` → `{boards: BoardSummary[]}`; `PUT` body plano `{name,widgets,baseVersion}`; `DELETE` **sin** `?version`, → `{deleted:true}`; 404 `board_not_found`; 409 `limit_reached` (+`message:"Máximo 100 tableros"`); tool de escritura → 400 `invalid_body` (`"La tool X no es de solo lectura"`), tool desconocida/catálogo caído → **se acepta**; 413 `payload_too_large`; 503 `boards_unavailable`; 500 `storage_error` con `message:"No se pudo guardar el tablero"` | `GET` devuelve boards completos; `PUT {baseVersion,board}`; `DELETE ?version=N`; `not_found`; 400 `limit_exceeded`; `invalid_tool` rechaza desconocidas; sin 413/503 | **Spec** (toda la tabla). Validación de tool con `deps.tools.find(tool)` (async, ya existe) |
| R-25 | API del store | `createMemoryBoardStore`, `openFileBoardStore(opts):Promise<BoardStore>` con **carga eager** y manejo de corrupto en la apertura; `list()→BoardSummary[]` (orden `updatedAt` desc, `name` asc); `remove(id)→boolean`; `create` lanza `Error("limit:boards")`; lecturas **no esperan** al mutex; log de corrupto = una línea exacta; `AppDeps.boards?` opcional | `createBoardStore(persistence)`, `filePersistence`, carga perezosa, todo por mutex, `AppDeps.boards` obligatorio | **Spec** en la API pública. Internamente se usa la separación del diseño (`makeStore(initial, persist)`), `Mutex` y `withRetry` |
| R-26 | `LIMITS` en el bundle | UI importa `LIMITS` "desde un módulo sin `node:*`" | Solo `export type` para no arrastrar zod | **Combinado**: `server/src/boardLimits.ts` (constantes, **sin imports**), reexportado por `boardSchema.ts`. La UI importa runtime solo `boardLimits`; los tipos por `import type` |
| R-27 | `index.ts` | `openFileBoardStore({dir})` **antes** de `createApp` | `createBoardStore(filePersistence())` | **Spec** (con `await` top-level; `module:"ESNext"` lo permite) |
| R-28 | Tipo de `McpTool.outputSchema` | TCT-01: "`outputSchema?: Record<string, unknown>` en `ToolInfo` y `McpTool`", pero su escenario pasa `"texto"`, `[1]` y `null` | — | `ToolInfo.outputSchema?: Record<string, unknown>` (spec, es el tipo exportado). `McpTool` (tipo **interno, no exportado**) usa **`outputSchema?: unknown`**: si no, el test del escenario no tipa (`npm run typecheck` rojo). El filtro `isPlainObject` hace el resto |
| R-51 | Reintentos del `rename` | BRD-03: "hasta 5 intentos con esperas 20, 40, 80, 160, 320 ms" (5 intentos solo admiten 4 esperas) | — | **5 intentos, 4 esperas `[20,40,80,160]`** (coincide con el escenario "rechaza tras 5 intentos" y con L4-04). La espera de 320 ms no se usa |

### 2.3 DASH web (pipeline y UI)

| ID | Tema | Spec dice | Design dice | **Se implementa** |
|---|---|---|---|---|
| R-29 | Layout de archivos | `web/src/lib/<modulo>.ts` plano; `web/src/components/*.tsx` plano | `lib/pipeline/*`, `components/boards/*` | **Spec** (plano). `args.ts`, `warnings.ts`, `pivotScalars.ts`, `useSeriesPalette.ts`, `useWidgetData.ts` del diseño **no se crean** |
| R-30 | Avisos | `Warning{code,severity,message,source?,detail?}` con textos literales; códigos `source_no_dimension, partial_sample, no_overlap, tz_mismatch, utc_bucket_shift, mixed_units, non_additive_agg, approx_agg, finer_than_source, dropped_no_key, source_failed, source_stub, source_empty, truncated_keys, others_grouped, pie_first_series_only, bucket_span_too_large, pii_dimension` | Unión por alias + `warningText()` y códigos distintos (`partial`, `source_error`, `tz_utc`, `null_keys_dropped`, `grain_too_fine`, `contract_changed`, `approx_avg`…) | **Spec**. Tipos `Warning`/`WarningCode` viven en `join.ts` |
| R-31 | Claves de serie | `seriesKey(alias,path)` = `${alias}__${path.replace(/[^A-Za-z0-9_]/g,"_")}` | `s<i>m<j>` | **Spec** |
| R-32 | `outerJoin` | `outerJoin(inputs: JoinInput[], opts)` → `JoinedTable{keyKind,keyLabel,grain?,rows:{key,values},series,warnings}`; `fillGaps` interno, `maxGapBuckets` 400; `no_overlap` = intersección de **todas** vacía; dimensión ordenada por total desc de la 1.ª serie con datos (nulls al final) y desempate `localeCompare("es")`; 2.ª unidad→eje derecho y **3.ª+ también derecho** | `outerJoin(SourceGroups[], kind)`, `fillTimeGaps` aparte, tope 2200, `no_overlap` si ninguna clave en ≥2 fuentes, 3.ª unidad→izquierdo | **Spec** |
| R-33 | `formatBucket` | `"02/10 14:00"`, `"02/10"`, `"Sem 28/09"` | `"02 oct 14h"` | **Spec** |
| R-34 | Etiquetas de dimensión | La etiqueta del eje X = la llave; llave nula = `NO_DATA_KEY = "(sin dato)"` | `dimensionLabel`, `ENUM_LABELS`, `__null__` | **Spec** (sin `dimensionLabel`) |
| R-35 | `bucketTime` | Regex `^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}))?`, ignora offset (incluida `Z`), inválidos → `null` | Convierte `Z` con `Intl` | **Spec** (sin `Intl`; validar fecha real con `Date.UTC` solo para aritmética) |
| R-36 | Grano más grueso (L3) | `finer_than_source` ⇒ la fuente queda **fuera** (`hasKey:false`) | Mejora: re-bucketizar todo al grano más grueso | **Decisión de Thomas**: se re-bucketizan **todas** las fuentes al grano más grueso (el pedido o el de la columna más gruesa); se emite el aviso `finer_than_source` con el texto exacto de la spec (por cada fuente más gruesa que lo pedido) y **ninguna fuente queda fuera**; `JoinedTable.grain` = grano usado |
| R-37 | Torta y "Otros" | Más de 8 → primeras 7 + "Otros" (suma) + `others_grouped` | "Otros" solo si la medida es aditiva | **Combinado**: spec cuando la serie es aditiva (`count`/`sum`); si **no** es aditiva (tasas/promedios) **no se suma**: se muestran las primeras `maxPieSlices` y se emite `truncated_keys` (`Se muestran las primeras ${k} de ${n} categorías.`). Ver pregunta Q-03 |
| R-38 | Modelo de gráfico | Unión `kind: cartesian\|pie\|table\|empty`; filas `{x, [seriesKey]}`; `ChartView({model})` sin `active` | Modelo plano `{rows,label,…}`; `ChartView({model,active})` | **Spec**. El padre no monta `ChartView` si la vista no está activa |
| R-39 | `validateWidget` | `{ok, obsolete, issues[]}` con códigos; `pii_dimension` = **warning** (no bloquea); `contractState` con razones `write\|no_contract\|opaque\|no_rowsets` | `{ok, errors[]}`; PII = error; `sourceAvailability` con razones extra (async, args PII) | **Spec**. No se agrega gating por args PII (`contractState` es cerrado). Ver Q-01 y Q-02 |
| R-40 | Ejecución | `runWidget(widget, {catalog, callTool, now?})` async + `mapWithLimit(widgets, 2, …)` | `computeWidget` síncrono + hook `useWidgetData` | **Spec** |
| R-41 | Rango redondeado | `roundedRange(days, now)` en `widgets.ts` (L3) | `roundedLastDays` en `args.ts` | **Spec**. `to` = próxima hora UTC `≥ now` (en punto exacto: `to = now`) |
| R-42 | `flattenRows` | Claves punteadas por `Column.path`; solo `numericString` se convierte con `toNumber`; record = solo columnas escalares; mapa: `{[key.name]:k,…}` | Normaliza todo (`toMeasure`/`toCell`), columnas heredadas | **Spec**. Se omiten columnas con `role:null` (la `nota` sin rol no entra a las filas). Los leaf con `x-flag` no son columnas |
| R-43 | `SLA_BREACHED` | WDP-12 en L3 | Paso 2 de L2 | **Spec** (L3, última tarea de la serie TDD) |
| R-44 | Orden L3/L4 | BRD-01 en L4 | `boardSchema` primero | **Combinado**: `boardSchema.ts`/`boardLimits.ts` (BRD-01) se hacen en **L3-01/L3-02** (los tipos los usa el front); L4 arranca en BRD-02 |
| R-45 | Colores | `stroke="var(--series-N)"`, paleta clara `#2f6fed #e8590c #2f9e44 #ae3ec9 #f08c00 #0c8599 #c2255c #6741d9`, oscura `#6ea0ff #ff922b #51cf66 #da77f2 #ffd43b #3bc9db #f783ac #9775fa` | Hook que resuelve `getComputedStyle`, paleta distinta | **Spec**. Fallback del hook SOLO si Thomas confirma que `var()` no pinta (Q-04) |
| R-46 | Textos/UI | Sub-pestañas **"Widgets fijos"** / **"Mis tableros"**; conflicto 409 con 2 botones y borrador conservado; `boardsApi` y `callToolForWidget` en `lib/api.ts`; tipos en `lib/boardTypes.ts`; clases `.chart-warnings`, `.chart-warning warn\|info`, `.span-2`, `.banner.bad`; contenedor `min-width:280px;height:280px` | "Indicadores"; reemplazo automático por la versión del servidor; `boardsApi.ts` aparte | **Spec** |
| R-47 | Unpivot | Fuente `unpivot:true` (solo record) + `key:{kind:"dimension",by:"metrica"}` + serie única `valor` | `join.kind:"measure"` | **Spec**. Unidad de la serie `valor` = la unidad común de las medidas elegidas; si difieren → `undefined` |
| R-48 | Reparto de lotes | TCT-06 en L3; TCT-05 en L4 | Igual | Igual |
| R-49 | `aggregateValues(…,"count")` | Texto: "count = cantidad de valores **no nulos**"; escenario: `[10,null,20,"x",undefined]` → `count` = **2** (contradicción interna de la spec) | `count` = no-nulos | **Escenario de la spec** en `aggregateValues` (cuenta números finitos). `aggregateRows` cuenta **no-nulos/no-vacíos** (para que `count` de una columna de texto sirva). Ver Q-08 |
| R-50 | `RunDeps.now` / `fetchedAt` | `now?: Date`, `fetchedAt: number` | — | Spec: `fetchedAt = (deps.now ?? new Date()).getTime()` |

---

## 3. Preguntas abiertas para Thomas — CERRADAS (todas con el default aprobado por Thomas el 2026-10-05)

> Estas filas ya **no** son preguntas: son decisiones. Implementá el default tal cual; no hace falta volver a consultarlas.

| ID | Pregunta | Default implementado |
|---|---|---|
| Q-01 | Columnas `x-pii` como llave de dimensión: spec WBU-07/WDP-10 las deja elegibles con **aviso** `pii_dimension` (no bloquea); tu decisión 2 dice "no elegible" para `session_id`. | `validateWidget` solo avisa (spec); el **editor no ofrece** columnas `pii` como llave (tu decisión). Un JSON editado a mano con llave pii se guarda con aviso. **Decisión: default aprobado por Thomas, 2026-10-05.** |
| Q-02 | En L6 tools como `intakes_checklist`/`contacts_summary` exigen `session_id`/`phone`, y los args se persisten en `boards.json` compartido (la spec no gatea; `design.md §5`, fila 12, sí). | Sin gating (spec): los args (aunque sean PII) se persisten en `boards.json`. El editor muestra la leyenda "El tablero es compartido: no pongas datos de clientes en los parámetros." **Decisión: default aprobado por Thomas, 2026-10-05.** |
| Q-03 | Torta con medida no aditiva y >8 categorías: la spec no distingue; el diseño evita sumar tasas (R-37). | Se aplica R-37 (no se suman tasas). **Decisión: default aprobado por Thomas, 2026-10-05.** |
| Q-04 | `var(--series-N)` en atributos SVG de Recharts (spec) vs resolverlo en JS (design). | `var()`. Si en la verificación manual (L5-15) los colores no se ven, usar el hook de `design.md §4.17 useSeriesPalette`. **Decisión: default aprobado por Thomas, 2026-10-05.** |
| Q-05 | WDP-10 `pie_needs_dimension`: "pie con `key.kind` no `dimension` y sin llave temporal" nunca se cumple por tipos. | Se avisa cuando `chart:"pie"` y `key.kind === "time"`. **Decisión: default aprobado por Thomas, 2026-10-05.** |
| Q-06 | `DELETE` sin `?version` (spec) pierde la protección contra borrar un tablero recién editado por otra persona. | Spec (sin versión); la UI pide `confirm` y el servidor deja `.bak`. **Decisión: default aprobado por Thomas, 2026-10-05.** |
| Q-07 | `keyLabel` de tiempo y mezcla de unidades en `unpivot` no los fija la spec. | `keyLabel`: `hora`/`día`/`semana`; en `dimension` = `key.by`. Unidad de `valor` = común o `undefined`. **Decisión: default aprobado por Thomas, 2026-10-05.** |
| Q-08 | La spec WDP-05 se contradice: la regla dice "`count` = valores no nulos" pero el escenario `[10,null,20,"x",undefined]` espera `count` = 2. | `aggregateValues` cumple el escenario (números finitos, `count` = 2); `aggregateRows` cuenta no-nulos reales (R-49). **Decisión: default aprobado por Thomas, 2026-10-05.** |
| Q-09 | Los contratos de L6 que solo declaran `x-requires-one-of` (`intakes_checklist`, `contacts_summary`) quedan **sin row sets** (la forma de `data` no se observó): en el constructor figuran como "No expone filas para graficar". | Se acepta (MOC-07 solo exige el `x-requires-one-of`). **Decisión: default aprobado por Thomas, 2026-10-05.** |
| P-1 | Reintentos del `rename` (R-51): 5 intentos con esperas `[20,40,80,160]` o 6 intentos incluyendo 320 ms. | **5 intentos, esperas `[20,40,80,160]`** (R-51, L4-04). **Decisión: default aprobado por Thomas, 2026-10-05.** |
| P-2 | El README/`env.example` del Dashboard dicen que el MCP va en la rama `feat/mcp-readonly-hint`, pero eso ya está en `main` del MCP. | **L4-08 (y L4-05 si toca `env.example`) corrige esa mención** en `README.md` y `env.example` (buscar `feat/mcp-readonly-hint` con Grep y dejar el texto neutro: "MCP en `main`"). **Decisión: default aprobado por Thomas, 2026-10-05.** |
| P-3 | La caché de lecturas de 30 s (TCT-05) también afecta al chat IA. | **L4-08 documenta en `README.md`** (sección "Tableros compartidos" o una "Caché de lecturas" adyacente): TTL 30 s, dedupe de llamadas en vuelo, no se cachea `ok:false`, y que el chat IA ve datos de hasta 30 s de antigüedad. **Decisión: default aprobado por Thomas, 2026-10-05.** |
| P-4 | Las specs MTR-01, TCT-01, BRD-03 y el encabezado de `tool-catalog` tienen errores ya neutralizados con R-19, R-28, R-51 y la matriz. | **Se corrigen al archivar el cambio** (`/sdd-archive`), no durante la implementación: DeepSeek NO edita specs. **Decisión: default aprobado por Thomas, 2026-10-05.** |

---

## LOTE L0 — Prerrequisitos y trazador (MCP, rama `feat/output-contracts`) · 4 tareas

> `live-shapes.md` ya existe (sondeo del 2026-10-02): el prerrequisito D8/L0 de la propuesta está cumplido para las 10 tools de L1. Este lote prepara la rama y **valida la hipótesis técnica** (zod/v4 `.meta()` + SDK) antes de escribir un solo contrato.

#### [x] L0-01 — Rama de trabajo y línea base verde (MCP)
- **Repo/rama**: MCP · crear `feat/output-contracts` desde `main` actual.
- **Cubre**: convención D9 (nunca `main`).
- **Depende de**: —
- **Archivos**: ninguno (solo git).
- **Pasos**: (1) `git status` en `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`: si hay cambios sin commitear ajenos a esta tarea → **PARAR y reportar**. (2) `git switch -c feat/output-contracts`. (3) `npm test` y `npm run typecheck`: deben estar **verdes** (línea base). Si no lo están → **PARAR y reportar** (no arreglar nada ajeno).
- **Aceptación**: `git branch --show-current` = `feat/output-contracts`; línea base verde anotada en el reporte del lote.
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `main` del MCP deploya a producción: **jamás** commitear/pushear en `main`. No hay commit en esta tarea.

#### [x] L0-02 — Piso del SDK `^1.30.0` + test guardián de `package.json` (MCP)
- **Repo/rama**: MCP · `feat/output-contracts`
- **Cubre**: MOC-11, MTR-03 (lista de `npm test`).
- **Depende de**: L0-01
- **Archivos**: crear `MCP/src/packageJson.test.ts`; modificar `MCP/package.json` (dependencia + línea `test`) y `MCP/package-lock.json` (entrada raíz).
- **RED (primero)**: crear `src/packageJson.test.ts` **sin** agregarlo todavía a `scripts.test`:
  ```ts
  import { test } from "node:test";
  import assert from "node:assert/strict";
  import { readdirSync, readFileSync } from "node:fs";

  const root = new URL("../", import.meta.url);
  const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
    dependencies: Record<string, string>; scripts: Record<string, string>;
  };
  function testFiles(dir: URL, prefix: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? testFiles(new URL(`${e.name}/`, dir), `${prefix}${e.name}/`)
      : e.name.endsWith(".test.ts") ? [`${prefix}${e.name}`] : []);
  }
  test("piso del SDK ^1.30.0 (MOC-11)", () => {
    assert.equal(pkg.dependencies["@modelcontextprotocol/sdk"], "^1.30.0");
  });
  test("toda *.test.ts de src/ y mock/ figura en scripts.test (lista explícita de npm test)", () => {
    const listed = new Set(pkg.scripts.test.split(/\s+/));
    for (const f of [...testFiles(new URL("src/", root), "src/"), ...testFiles(new URL("mock/", root), "mock/")])
      assert.ok(listed.has(f), `${f} falta en la línea "test" de package.json`);
  });
  ```
  Correr `npx tsx --test src/packageJson.test.ts` → **ROJO** (piso `^1.12.0` y el propio archivo no está en la lista).
- **GREEN**: en `package.json` poner `"@modelcontextprotocol/sdk": "^1.30.0"` y agregar `src/packageJson.test.ts` al final de la línea `"test"`. En `package-lock.json` editar **a mano** `packages[""].dependencies["@modelcontextprotocol/sdk"]` a `"^1.30.0"` (NO correr `npm install`: el instalado ya es 1.30.0; solo se alinea el rango; si `package-lock.json` no tiene esa entrada, reportar).
- **Aceptación**: ambos tests verdes; `npm test` verde.
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: de acá en más, **toda tarea que cree un `*.test.ts` lo agrega a la línea `test`** (este guardián falla si no). `mock/*.test.ts` también cuenta.
- **Commit**: `chore(mcp): subir piso del SDK a ^1.30.0 y guardián de la lista de tests`

#### [x] L0-03 — TEST TRAZADOR: zod/v4 `.meta()` → `tools/list` y `structuredContent` → `tools/call` (MCP)
- **Repo/rama**: MCP · `feat/output-contracts`
- **Cubre**: hipótesis base de MOC-02 (R-16), D1.
- **Depende de**: L0-02
- **Archivos**: crear `MCP/src/zodV4Tracer.test.ts`; agregarlo a `scripts.test`.
- **Qué prueba**: usando **solo** el SDK y zod crudo (nada de código nuestro) que (a) `.meta({"x-*":…})` de `zod/v4` aparece en el `outputSchema` de `tools/list`; (b) un `inputSchema` **zod v3** y un `outputSchema` **zod v4** conviven en el mismo `registerTool`; (c) `structuredContent` llega al cliente; (d) el servidor **valida** `structuredContent` (uno inválido sale `isError:true` con "Output validation error"); (e) `z.looseObject` no emite `additionalProperties:false`.
- **RED/GREEN**: este test es de **caracterización**: se espera **VERDE** de entrada. Si sale rojo, la hipótesis del cambio completo es falsa → **DETENERSE Y REPORTAR A THOMAS** (con el mensaje exacto del fallo). **No inventar workarounds** (nada de `_meta`, nada de zod v3).
- **Código** (completo):
  ```ts
  import { test } from "node:test";
  import assert from "node:assert/strict";
  import { Client } from "@modelcontextprotocol/sdk/client/index.js";
  import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
  import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  import { z as z3 } from "zod";
  import { z } from "zod/v4";

  type Json = Record<string, unknown>;
  const M = { "x-role": "measure", "x-unit": "count" };

  /** x-* de un nodo + los de TODAS sus ramas anyOf (la meta puede caer en la propiedad o en una rama). */
  function flatX(node: unknown, acc: Json = {}): Json {
    if (typeof node !== "object" || node === null) return acc;
    const n = node as Json;
    for (const [k, v] of Object.entries(n)) if (k.startsWith("x-")) acc[k] = v;
    if (Array.isArray(n.anyOf)) for (const b of n.anyOf) flatX(b, acc);
    return acc;
  }
  function* walk(node: unknown): Generator<Json> {
    if (typeof node !== "object" || node === null) return;
    if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
    yield node as Json;
    for (const v of Object.values(node)) yield* walk(v);
  }

  async function connect(env: unknown) {
    const server = new McpServer({ name: "tracer", version: "0.0.0" });
    server.registerTool(
      "t",
      {
        inputSchema: { q: z3.string().optional() }, // raw shape zod v3 (como opsCatalog)
        outputSchema: z.looseObject({
          ok: z.boolean(),
          data: z.looseObject({
            a: z.number().nullable().meta(M).optional(),        // composición A (la que usarán los helpers)
            b: z.number().nullish().meta(M),                     // composición B
            c: z.number().meta(M).nullish(),                     // composición C
            m: z.record(z.string(), z.number().nullable()).nullable()
              .meta({ "x-rows": { id: "m", label: "Mapa" }, "x-key": { name: "k", "x-role": "dimension" } }).optional(),
          }).optional(),
        }),
      },
      async () => ({ content: [{ type: "text" as const, text: JSON.stringify(env) }], structuredContent: env as Json }),
    );
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    const client = new Client({ name: "c", version: "0.0.0" });
    await client.connect(ct);
    return { client, close: async () => { await client.close(); await server.close(); } };
  }

  test("tools/list expone x-* de zod/v4 .meta() (composición A) y x-rows/x-key", async (t) => {
    const { client, close } = await connect({ ok: true, data: { a: 1, b: 2, c: 3, m: { x: 1 } } });
    const { tools } = await client.listTools();
    const out = tools[0].outputSchema as Json & { properties: Json };
    const data = (out.properties.data as Json & { properties: Json });
    const dataProps = ((): Json => { // data puede venir envuelto en anyOf
      const d = out.properties.data as Json;
      return ((d.properties as Json) ?? ((d.anyOf as Json[]).find((b) => b.properties) as Json).properties) as Json;
    })();
    void data;
    for (const k of ["a", "b", "c"]) t.diagnostic(`composición ${k}: ${JSON.stringify(flatX(dataProps[k]))}`);
    assert.equal(flatX(dataProps.a)["x-role"], "measure", "composición A (nullable→meta→optional) debe exponer x-role");
    assert.equal(flatX(dataProps.a)["x-unit"], "count");
    assert.deepEqual(flatX(dataProps.m)["x-rows"], { id: "m", label: "Mapa" });
    assert.deepEqual(flatX(dataProps.m)["x-key"], { name: "k", "x-role": "dimension" });
    for (const n of walk(out)) assert.notEqual(n.additionalProperties, false, "z.looseObject no debe emitir additionalProperties:false");
    await close();
  });

  test("tools/call con inputSchema v3 + outputSchema v4: structuredContent llega y valida", async () => {
    const env = { ok: true, data: { a: 1, b: null, m: { x: null } }, trace_id: "t1" };
    const { client, close } = await connect(env);
    await client.listTools(); // el cliente cachea validadores y también valida
    const res = await client.callTool({ name: "t", arguments: { q: "x" } });
    assert.ok(!res.isError, JSON.stringify(res.content));
    assert.deepEqual(res.structuredContent, env);
    await close();
  });

  test("el servidor valida structuredContent contra el outputSchema (inválido → isError)", async () => {
    const { client, close } = await connect({ ok: "no-es-boolean" });
    const res = await client.callTool({ name: "t", arguments: {} });
    assert.equal(res.isError, true);
    assert.match(JSON.stringify(res.content), /Output validation error/);
    await close();
  });
  ```
- **Aceptación**: los 3 tests verdes. En el reporte del lote **pegar los `diagnostic` de las composiciones A/B/C** (dónde cae la meta). Si A no expone `x-role` pero B o C sí → reportar: se cambia el orden de composición en los helpers (decisión de Claude/Thomas), **no** improvisar.
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: si `npm run typecheck` se queja del tipo de `outputSchema` (zod/v4 vs tipos del SDK), castear **solo en el test** (`as never`) y anotarlo; si el error aparece también en `registerTools.ts` más adelante, reportar. `inputSchema` raw shape v3 + `outputSchema` v4 en la misma tool es exactamente lo que hará `registerTools`.
- **Commit**: `test(mcp): trazador zod/v4 meta + structuredContent con InMemoryTransport`

#### [x] L0-04 — Resolver "81 vs 82" lecturas (MCP)
- **Repo/rama**: MCP · `feat/output-contracts`
- **Cubre**: MOC-06 (preparación), R-13.
- **Depende de**: L0-02
- **Archivos**: modificar `MCP/src/readOnlyOps.test.ts` (leerlo antes; agregar los imports que falten: `opsCatalog`, `toolNameFor` desde `./toolName.js`, `READ_ONLY_TOOLS`).
- **Hallazgo ya verificado** (reconfirmalo con `Grep` en `MCP/src/readOnlyOps.ts`): `READ_ONLY_TOOLS` tiene **82** nombres y `KNOWN_WRITE_TOOLS` 13 (total 95). El "81" de `live-shapes.md` son lecturas **no asíncronas**: la excepción es `vehicles__vehicles_market_range` (`async:true`). Producción = 82 = repo → **no falta ninguna tool**. `design.md` ("81") y `exploration.md` ("69") están equivocados/desactualizados.
- **RED**: agregar a `readOnlyOps.test.ts` (verde de entrada, es caracterización; si sale rojo → reportar el conteo real):
  ```ts
  test("hay 82 lecturas: 81 síncronas + vehicles__vehicles_market_range (async)", () => {
    const asyncReads = opsCatalog.flatMap((d) => d.ops.filter((o) => o.async).map((o) => toolNameFor(d.name, o.op))).filter((n) => READ_ONLY_TOOLS.has(n));
    assert.equal(READ_ONLY_TOOLS.size, 82);
    assert.deepEqual(asyncReads, ["vehicles__vehicles_market_range"]);
    assert.equal(READ_ONLY_TOOLS.size - asyncReads.length, 81);
    assert.equal(opsCatalog.reduce((n, d) => n + d.ops.length, 0), 95);
  });
  ```
- **Aceptación**: test verde; en el reporte del lote dejar escrito "82 lecturas = 10 contratadas (L1) + 72 opacas".
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Commit**: `test(mcp): fijar conteo de lecturas (82 = 81 sync + 1 async)`

### 🛑 PUNTO DE PARADA L0 — checklist de revisión
- [x] Rama `feat/output-contracts`, ningún commit en `main`.
- [x] Piso SDK `^1.30.0` en `package.json` **y** `package-lock.json` raíz; guardián de la lista de tests presente y en `npm test`.
- [x] Trazador `zodV4Tracer.test.ts` verde y diagnósticos A/B/C pegados en el reporte (**si rojo: parar, no seguir a L1**).
- [x] Conteo 82/81/72 documentado; `npm test` y `npm run typecheck` verdes.

---

## LOTE L1 — Contratos de salida y `registerTool` (MCP) · 17 tareas

> Referencias: `specs/mcp-output-contracts/spec.md` (MOC-01…MOC-11), `specs/mcp-tool-registration/spec.md` (MTR-01…MTR-04), `design.md §2`. **Aplicar la sección 2.1 (R-01…R-18): donde `design.md §2` muestra `role.*`, `cell.*`, `flag.*`, `dataObject`, `x-flag-when`, `x-rows.kind`, `x-key.role`, `x-contract`, row sets anidados o ids distintos, ganan las specs.**

#### [x] L1-01 — Helpers de campo: `time`, `dimension`, `measure`, `measureFromString`, `pii`, `partialFlag` (MCP)
- **Repo/rama**: MCP · `feat/output-contracts` · **Cubre**: MOC-01 (1.ª mitad), MOC-05 (reglas de modelado), R-01/R-05/R-06.
- **Depende de**: L0-03
- **Archivos**: crear `MCP/src/outputContracts.ts`, `MCP/src/contracts/jsonSchemaUtils.ts` (utilidades de test, sin dependencias del proyecto), `MCP/src/outputContracts.test.ts`; agregar `src/outputContracts.test.ts` a `scripts.test`.
- **RED (primero)** — `outputContracts.test.ts` (importa `./outputContracts.js`, que no existe → rojo). Primero crear `jsonSchemaUtils.ts`:
  ```ts
  import { z } from "zod/v4";
  export type Json = Record<string, unknown>;
  export const toJson = (s: z.ZodType): Json => z.toJSONSchema(s, { io: "output", target: "draft-7" }) as Json;
  export function branches(node: unknown): Json[] {           // nodo + sus ramas anyOf (recursivo)
    if (typeof node !== "object" || node === null) return [];
    const n = node as Json;
    return [n, ...(Array.isArray(n.anyOf) ? n.anyOf.flatMap(branches) : [])];
  }
  export function flatX(node: unknown): Json {                  // x-* donde sea que hayan caído
    return Object.assign({}, ...branches(node).map((b) => Object.fromEntries(Object.entries(b).filter(([k]) => k.startsWith("x-")))));
  }
  export const propsOf = (node: unknown): Json => ((branches(node).find((b) => b.properties) as Json | undefined)?.properties as Json) ?? {};
  export function getProp(node: unknown, ...path: string[]): Json {
    let cur: unknown = node;
    for (const k of path) { cur = propsOf(cur)[k]; if (!cur) throw new Error(`falta la propiedad ${k} (ruta ${path.join(".")})`); }
    return cur as Json;
  }
  export const mapValue = (node: unknown): Json | undefined =>
    branches(node).map((b) => b.additionalProperties).find((v) => typeof v === "object" && v !== null && Object.keys(v as Json).length > 0) as Json | undefined;
  export function* walk(node: unknown): Generator<Json> {
    if (typeof node !== "object" || node === null) return;
    if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
    yield node as Json;
    for (const v of Object.values(node)) yield* walk(v);
  }
  ```
  Casos del test (usar `toJson(z.looseObject({ p: <helper> }))` y `getProp(json, "p")`):
  1. `time({grain:"day",tz:"utc"})` → `flatX` tiene `x-role:"time"`, `x-grain:"day"`, `x-tz:"utc"`; `safeParse` acepta `"2026-10-01T10:00:00-06:00"`, `null`, `undefined`.
  2. `time()` → `x-role:"time"` y **no** tiene `x-tz` ni `x-grain` (R-05).
  3. `measure("pct",{agg:"avg",additive:false})` → `x-role:"measure"`, `x-unit:"pct"`, `x-agg-default:"avg"`, `x-additive:false`.
  4. `measure("count")` → `x-unit:"count"`, y **sin** claves `x-additive` ni `x-agg-default`.
  5. `measure("ms")` sin opts → `x-additive:false` (no aditiva por defecto) y sin `x-agg-default`; `measure("mxn")` → aditiva (sin `x-additive`).
  6. `measure("usd" as never)` → `assert.throws(..., { message: "x-unit inválida: usd" })`.
  7. `measure("count")` valida `3`, `3.5`, `null`, `undefined`; **rechaza** `"x"`.
  8. `dimension()` valida `"a"`, `1`, `true`, `null`; con `{pii:true}` → `x-pii:true` y `x-role:"dimension"`; sin pii **no** tiene `x-pii`.
  9. `measureFromString("mxn")` → valida `"1234.50"`, `1234.5`, `null`; `x-numeric-string:true`, `x-unit:"mxn"`.
  10. `partialFlag()` → `x-flag:"partial"` **sin** `x-partial-when`; `partialFlag(false)` → `x-partial-when:false`; `partialFlag("non-null")` → `"non-null"`; valida `true`, `"abc"`, `null`.
  11. `pii(z.string().nullable())` → `flatX` tiene `x-pii:true`.
  12. Documentar: un test que, para `time()`, `measure("count")`, `dimension()` verifica con `flatX` (no con posición fija) — la spec exige "documenta en qué nodo cae la meta y el extractor acepta ambas posiciones". Agregar `t.diagnostic` con el JSON de `measure("pct")`.
- **GREEN** — `outputContracts.ts` (parte 1):
  ```ts
  import { z } from "zod/v4";

  export const UNITS = ["count", "pct", "mxn", "ms", "s", "h", "score"] as const;
  export type Unit = (typeof UNITS)[number];
  export type Grain = "hour" | "day" | "week";
  export type Tz = "utc" | "cdmx";
  export type Agg = "sum" | "avg" | "min" | "max" | "count";
  type Meta = Record<string, unknown>;
  const ADDITIVE_UNITS: ReadonlySet<Unit> = new Set<Unit>(["count", "mxn"]);

  function assertUnit(u: string): asserts u is Unit {
    if (!(UNITS as readonly string[]).includes(u)) throw new Error(`x-unit inválida: ${u}`);
  }
  function measureMeta(unit: Unit, opts: { agg?: Agg; additive?: boolean } = {}): Meta {
    assertUnit(unit);
    const additive = opts.additive ?? ADDITIVE_UNITS.has(unit);
    return { "x-role": "measure", "x-unit": unit, ...(opts.agg ? { "x-agg-default": opts.agg } : {}), ...(additive ? {} : { "x-additive": false }) };
  }

  // Composición: .nullable().meta(M).optional()  (== nullish; x-* queda a nivel de propiedad). Ver R-06.
  export function time(opts: { grain?: Grain; tz?: Tz } = {}) {
    return z.string().nullable()
      .meta({ "x-role": "time", ...(opts.grain ? { "x-grain": opts.grain } : {}), ...(opts.tz ? { "x-tz": opts.tz } : {}) }).optional();
  }
  export function dimension(opts: { pii?: boolean } = {}) {
    return z.union([z.string(), z.number(), z.boolean()]).nullable()
      .meta({ "x-role": "dimension", ...(opts.pii ? { "x-pii": true } : {}) }).optional();
  }
  export function measure(unit: Unit, opts?: { agg?: Agg; additive?: boolean }) {
    return z.number().nullable().meta(measureMeta(unit, opts)).optional();
  }
  /** Medida que n8n manda como string numérico (ej. `amount` de deals). El front la convierte con toNumber(). */
  export function measureFromString(unit: Unit, opts?: { agg?: Agg; additive?: boolean }) {
    return z.union([z.string(), z.number()]).nullable().meta({ ...measureMeta(unit, opts), "x-numeric-string": true }).optional();
  }
  export function partialFlag(when: true | false | "non-null" = true) {
    return z.union([z.boolean(), z.string()]).nullable()
      .meta({ "x-flag": "partial", ...(when !== true ? { "x-partial-when": when } : {}) }).optional();
  }
  /** Dato personal: no se grafica; solo count_distinct. Para strings: pii(z.string().nullable()).optional() */
  export function pii<T extends z.ZodType>(s: T): T { return s.meta({ "x-pii": true }) as T; }
  ```
  (Se completa en L1-02 con `obj`, `rowsArray`, etc.)
- **Aceptación**: tests verdes; `npm run typecheck` verde.
- **Checkpoint**: `npm test` + `npm run typecheck` (MCP).
- **Gotchas**: (a) `.meta()` va **después de `.nullable()` y antes de `.optional()`**; (b) **no** compartir instancias de schema entre campos (los helpers crean instancias nuevas en cada llamada); (c) números siempre `z.number()` (nunca `.int()`); (d) NO importar `"zod"` (v3) en este archivo.
- **Commit**: `feat(mcp): helpers de campo para outputSchema (time, dimension, measure, flags)`

#### [x] L1-02 — Helpers de estructura: `obj`, `rowsArray`, `rowsMap`, `rowsRecord`, `requiresOneOf`, `envelope`, `opaqueContract` (MCP)
- **Repo/rama**: MCP · `feat/output-contracts` · **Cubre**: MOC-01 (2.ª mitad), MOC-03, MOC-04 (genérico), MOC-07 (helper), R-02/R-03/R-09.
- **Depende de**: L1-01
- **Archivos**: modificar `MCP/src/outputContracts.ts` y `MCP/src/outputContracts.test.ts`.
- **RED**: agregar al test:
  1. `rowsArray("items","Sesiones", obj({ etapa: dimension() }))` → `flatX(prop)["x-rows"]` **deepEqual** `{id:"items",label:"Sesiones"}` (sin `kind`); `branches(prop)` incluye un nodo `type:"array"`; `safeParse([{etapa:"A"}])` ok, `null` ok.
  2. `rowsMap("por_dia","Por día",{name:"dia",role:"time",grain:"day",tz:"cdmx"}, obj({ tasa_pct: measure("pct",{agg:"avg",additive:false}) }))` → `x-rows` deepEqual `{id:"por_dia",label:"Por día"}`; `x-key` **deepEqual** `{name:"dia","x-role":"time","x-grain":"day","x-tz":"cdmx"}`; `flatX(getProp(mapValue(prop), "tasa_pct"))` tiene `x-unit:"pct"`, `x-additive:false`; `safeParse({"2026-10-01":{tasa_pct:15}})` ok; `safeParse("x")` **falla**.
  3. `rowsMap` con valor escalar `measure("count")` y `valueName:"n"` → `x-value-name:"n"`; sin `valueName` no emite `x-value-name`; `x-key` de dimensión **no** incluye `x-grain`/`x-tz`.
  4. `rowsRecord("resumen","Resumen",{ sesiones: measure("count") })` → `x-rows` `{id:"resumen",label:"Resumen"}` y `safeParse({sesiones:1,extra:"x"})` ok (loose).
  5. `obj({})` → ningún nodo con `additionalProperties:false` (`walk`); acepta claves extra.
  6. `requiresOneOf(envelope(obj({})), [["a","b"]])` → raíz conserva `type:"object"` y tiene `x-requires-one-of:[["a","b"]]`.
  7. `envelope(obj({ n: measure("count") }))` valida: `{ok:true,data:{n:1},trace_id:"t"}`, `{ok:true,data:{}}`, `{ok:true,data:null}`, `{ok:true}` (data ausente), `{ok:true,data:{n:1,extra:1},foo:1}`; **rechaza** `{data:{}}` (falta `ok`) y `{ok:"x"}`.
  8. `opaqueContract` → raíz `x-shape:"opaque"`; valida `{ok:true,data:{cualquier:"cosa"}}`, `{ok:false,error:"x"}`; ningún nodo con `additionalProperties:false`; **no** tiene `x-contract` (R-09).
- **GREEN** — agregar a `outputContracts.ts`:
  ```ts
  export function obj<S extends Record<string, z.ZodType>>(shape: S) { return z.looseObject(shape); }

  export function rowsArray(id: string, label: string, item: z.ZodObject<any, any>) {
    return z.array(item).nullable().meta({ "x-rows": { id, label } }).optional();
  }
  export function rowsMap(
    id: string, label: string,
    key: { name: string; role: "time" | "dimension"; grain?: Grain; tz?: Tz },
    value: z.ZodType, valueName?: string,
  ) {
    return z.record(z.string(), value).nullable().meta({
      "x-rows": { id, label },
      "x-key": { name: key.name, "x-role": key.role, ...(key.grain ? { "x-grain": key.grain } : {}), ...(key.tz ? { "x-tz": key.tz } : {}) },
      ...(valueName ? { "x-value-name": valueName } : {}),
    }).optional();
  }
  /** `data` (o un objeto) que es una sola fila de escalares. Los hijos con x-rows (mapas/arrays) siguen siendo row sets propios. */
  export function rowsRecord(id: string, label: string, shape: Record<string, z.ZodType>) {
    return z.looseObject(shape).nullable().meta({ "x-rows": { id, label } }).optional();
  }
  export function requiresOneOf<T extends z.ZodType>(schema: T, groups: string[][]): T {
    return schema.meta({ "x-requires-one-of": groups }) as T;
  }
  /** Envelope = lo que devuelve n8nClient y viaja como structuredContent. TODO nullish/loose: STUB/{}/{error}/{found:false} validan. */
  export function envelope(data: z.ZodType) {
    return z.looseObject({
      ok: z.boolean(),
      data: data.nullish(),
      error: z.string().nullish(),
      trace_id: z.string().nullish(),
      took_ms: z.number().nullish(),
      job_id: z.string().nullish(),
    });
  }
  export const opaqueContract = envelope(z.unknown()).meta({ "x-shape": "opaque" });
  ```
- **Aceptación**: tests verdes; typecheck verde.
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: (a) si `z.ZodObject<any, any>` da error de tipos en tu versión, usar `z.ZodType` (la spec dice ZodObject pero es interno); (b) `data.nullish()` sobre un valor que ya es `.optional()` anida wrappers: el extractor del front los desenvuelve (profundidad hasta 5); (c) `opaqueContract` es una constante **compartida entre tools**: está bien porque cada tool se serializa por separado; lo que **no** se puede es reutilizar la misma instancia **dentro de un mismo schema** (genera `$ref`/`$defs`) → helpers como `statsS()` son funciones.
- **Commit**: `feat(mcp): helpers de estructura para outputSchema (rows*, envelope, opaque)`

#### [x] L1-03 — MOC-02: `tools/list` y `tools/call` con los helpers (MCP)
- **Repo/rama**: MCP · `feat/output-contracts` · **Cubre**: MOC-02.
- **Depende de**: L1-02
- **Archivos**: modificar `MCP/src/outputContracts.test.ts`.
- **RED/GREEN**: agregar (mismo patrón del trazador, pero con los helpers de `./outputContracts.js`). Tool `t` registrada con `registerTool("t", { outputSchema: envelope(obj({ n: measure("count") })) }, cb)`:
  - Test 1 (spec "tools/list expone anotaciones"): `tools[0].outputSchema.properties.data` contiene en algún nivel `x-role:"measure"` y `x-unit:"count"` (usar `flatX(getProp(outputSchema,"data","n"))`).
  - Test 2 (spec "tools/call devuelve structuredContent"): cb devuelve `{ content:[{type:"text",text:JSON.stringify(env)}], structuredContent: env }` con `env = {ok:true,data:{n:3},trace_id:"t1"}`; `res.structuredContent` deepEqual `env` y `res.isError` falsy.
- **Aceptación**: verde. (Debería pasar de entrada si L0-03 pasó; si falla acá y no en L0-03, el bug está en los helpers → arreglarlos en esta tarea.)
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Commit**: `test(mcp): MOC-02 outputSchema visible por tools/list y structuredContent por tools/call`

#### [x] L1-04 — Andamiaje de contratos: `contracts/index.ts` vacío, `shared.ts`, `fixtures.ts` (EDGE_DATA) y `contracts.test.ts` genérico (MCP)
- **Repo/rama**: MCP · `feat/output-contracts` · **Cubre**: MOC-03, MOC-04, R-18.
- **Depende de**: L1-03
- **Archivos**: crear `MCP/src/contracts/shared.ts`, `MCP/src/contracts/fixtures.ts`, `MCP/src/contracts/index.ts`, `MCP/src/contracts/contracts.test.ts`; agregar `src/contracts/contracts.test.ts` a `scripts.test`.
- **RED**: `contracts.test.ts` genérico que **itera** `OUTPUT_CONTRACTS` (queda vacío hasta L1-05; cada tarea siguiente lo va llenando y estos tests cubren cada contrato nuevo automáticamente). Tests (código base en `design.md §2.10`, **adaptado** a: `toJson` de `jsonSchemaUtils`, `OPAQUE_TOOLS` como `Record`, sin `x-contract`, sin `kind`, `x-key["x-role"]`):
  1. **MOC-03**: ningún nodo de `toJson(schema)` de cada contrato **y de `opaqueContract`** tiene `additionalProperties === false`.
  2. **MOC-04**: para cada contrato y cada entrada de `EDGE_DATA`: `schema.safeParse({ok:true, data, trace_id:"t"}).success === true`. Además `{ok:true,data:null}` y `{ok:true}`.
  3. **Anotaciones válidas**: `x-role ∈ {time,dimension,measure}`; todo `x-role:"measure"` (con `flatX`) tiene `x-unit ∈ UNITS`; todo `x-rows.id` único por tool; todo nodo con `x-rows` que sea mapa (`mapValue` presente o `x-key` presente) tiene `x-key`; todo contrato declara ≥1 `x-rows`; ningún `x-rows` trae `kind` (R-03).
  4. **Fixtures**: cada contrato tiene ≥1 fixture en `CONTRACT_FIXTURES[name]` y todas validan como `{ok:true,data:fixture,trace_id:"t"}`; y **cada row set declarado existe en la fixture** (helper `rowSetPaths(json): string[]` **definido y exportado en `jsonSchemaUtils.ts`** junto con `itemsOf(node)`; recorre `properties` por `branches` y junta la ruta punteada (`"data"`, `"data.por_dia"`) de cada nodo con `x-rows` — sin descender dentro de `items`/`additionalProperties`; verificar que el valor de la fixture en esa ruta no sea `undefined/null`; para la ruta `"data"` vale `typeof fixture === "object"`). `itemsOf`: `export const itemsOf = (node: unknown): Json | undefined => branches(node).map((b) => b.items).find((v) => typeof v === "object" && v !== null) as Json | undefined;`
  5. **Forma rota**: placeholder que se completa cuando exista `obs__metrics_handoff_rate` (L1-05): `por_dia:"x"` **no** valida.
  Crear con `EDGE_DATA`:
  ```ts
  export const EDGE_DATA: Record<string, unknown> = {
    stub: { mensaje: "TODO: implementar la op real", params_recibidos: { from: "2026-09-25T00:00:00Z" }, motivo_bloqueo: "sintético" },
    vacio: {},
    errorEmbebido: { items: [], total: 0, error: "fallo sintético" },
    soloError: { error: "fallo sintético" },
    noEncontrado: { found: false, session_id: "sesion-0001" },
  };
  export const CONTRACT_FIXTURES: Record<string, unknown[]> = {};
  ```
  `shared.ts` (código; usa **helpers planos** de L1-01/02):
  ```ts
  import { z } from "zod/v4";
  import { dimension, measure, obj, partialFlag, pii, time } from "../outputContracts.js";

  export const text = () => z.string().nullish();
  export const piiText = () => pii(z.string().nullable()).optional();
  export const pctRate = () => measure("pct", { agg: "avg", additive: false });
  export const rango = () => obj({ desde: time(), hasta: time(), por_defecto: z.boolean().nullish() }).nullish();
  /** Estadística de duración en segundos (latency, ai_runs.duracion). Función: instancia nueva por uso. */
  export const statsS = () => obj({
    cantidad: measure("count"),
    promedio_s: measure("s", { agg: "avg", additive: false }),
    p50_s: measure("s", { agg: "avg", additive: false }),
    p90_s: measure("s", { agg: "avg", additive: false }),
    max_s: measure("s", { agg: "max", additive: false }),
  });
  export const muestra = (extra: Record<string, z.ZodType>) => obj({ ...extra, parcial: partialFlag() }).nullish();
  /** Fila de sesión (sessions_active / sessions_list). session_id lleva x-pii (decisión de Thomas, R-12). */
  export const sessionRow = () => obj({
    _id: text(), session_id: dimension({ pii: true }), telefono: piiText(), contact_id: text(),
    etapa: dimension(), etapa_detalle: dimension(), estado_fsm: dimension(), sla: dimension(),
    excepcion: dimension(), desenlace: dimension(), iniciado_en: time(), ultimo_evento_en: time(),
  });
  ```
  `index.ts` (andamio; se completa en L1-12):
  ```ts
  import type { z } from "zod/v4";
  export const OUTPUT_CONTRACTS: Record<string, z.ZodType> = {};
  export const OPAQUE_TOOLS: Record<string, string> = {};
  ```
- **GREEN**: los tests iteran colecciones vacías → verdes (vacuos a propósito); el test 4/5 se valida realmente desde L1-05.
- **Aceptación**: `npm test` verde; archivos agregados a `scripts.test`.
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `z.ZodType` en vez de `z.ZodObject` para el `Record` (evita choques de genéricos `$loose`); `statsS()`/`rango()` son **funciones** (no constantes).
- **Commit**: `test(mcp): andamiaje de contratos y tests genéricos (MOC-03/04)`

#### [x] L1-05 — Contrato `obs__metrics_handoff_rate` (MCP)
- **Repo/rama**: MCP · `feat/output-contracts` · **Cubre**: MOC-05 (handoff_rate), MOC-03/04 (por loop).
- **Depende de**: L1-04
- **Archivos**: crear `MCP/src/contracts/obs.ts`; modificar `contracts/index.ts` (registrar), `contracts/fixtures.ts`, `contracts/contracts.test.ts`.
- **RED**: (1) en `fixtures.ts` agregar la fixture de la spec MOC-05 ("fixture real valida", `por_dia` **desordenado** a propósito, valores sintéticos) bajo `CONTRACT_FIXTURES.obs__metrics_handoff_rate`. (2) en `contracts.test.ts` agregar:
  - "handoff_rate: `por_dia` es mapa con clave de tiempo": `getProp(json,"data","por_dia")` → `x-rows` deepEqual `{id:"por_dia",label:"Por día"}`, `x-key` deepEqual `{name:"dia","x-role":"time","x-grain":"day","x-tz":"cdmx"}`, y `flatX(getProp(mapValue(prop),"tasa_pct"))` con `x-unit:"pct"`, `x-additive:false`.
  - "handoff_rate: `tasa_derivacion_pct` no aditiva" (`x-additive:false`).
  - ids de row sets = `["resumen","por_intencion_inicial","por_dia","motivos"]` (derivar con `rowSetPaths`; rutas `data`, `data.por_intencion_inicial`, `data.por_dia`, `data.motivos_de_derivacion`).
  - "forma rota": `safeParse({ok:true,data:{por_dia:"x"},trace_id:"t"}).success === false`.
  Rojo: el contrato no existe (`OUTPUT_CONTRACTS.obs__metrics_handoff_rate` undefined).
- **GREEN** (`obs.ts`, 1.ª parte; helpers planos, ver R-01/R-08):
  ```ts
  import { z } from "zod/v4";
  import { envelope, measure, obj, rowsMap, rowsRecord } from "../outputContracts.js";
  import { dimension, time } from "../outputContracts.js";
  import { pctRate, rango, text } from "./shared.js";

  const tasaPorGrupo = () => obj({ sesiones: measure("count"), derivadas: measure("count"), tasa_pct: pctRate() });

  export const obsContracts: Record<string, z.ZodType> = {
    obs__metrics_handoff_rate: envelope(
      rowsRecord("resumen", "Resumen", {
        rango: rango(),
        sesiones: measure("count"),
        derivadas_a_humano: measure("count"),
        tasa_derivacion_pct: pctRate(),
        con_propuesta: measure("count"),
        por_intencion_inicial: rowsMap("por_intencion_inicial", "Por intención inicial", { name: "intencion", role: "dimension" }, tasaPorGrupo()),
        // por_dia llega DESORDENADO y en hora CDMX ("YYYY-MM-DD"): el contrato no ordena; el pipeline sí.
        por_dia: rowsMap("por_dia", "Por día", { name: "dia", role: "time", grain: "day", tz: "cdmx" }, tasaPorGrupo()),
        motivos_de_derivacion: rowsMap("motivos", "Motivos de derivación", { name: "motivo", role: "dimension" }, measure("count")),
        nota: text(),
      }),
    ),
  };
  ```
  (eliminar imports no usados al final). Registrar en `index.ts`: `import { obsContracts } from "./obs.js"; export const OUTPUT_CONTRACTS = { ...obsContracts };` (los demás archivos se suman tarea a tarea).
- **Aceptación**: tests de la tarea + loops genéricos (aditivos/edge/fixtures/anotaciones) verdes para este contrato.
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: el row set `resumen` es el **record en `data`** y `por_dia` etc. cuelgan de él (R-08); el valor del mapa `motivos` es un escalar `measure("count")` (columna `valor`).
- **Commit**: `feat(mcp): contrato obs__metrics_handoff_rate`

#### [x] L1-06 — Contratos record: `obs__metrics_funnel` y `handoff__handoffs_response_time` (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-05 (funnel, tiempos). **Depende de**: L1-05
- **Archivos**: modificar `contracts/obs.ts`; crear `contracts/handoff.ts`; modificar `contracts/index.ts`, `fixtures.ts`, `contracts.test.ts`.
- **RED**: fixtures sintéticas (forma de `live-shapes.md` "obs__metrics_funnel" y "handoff__handoffs_response_time"); tests: (a) funnel: `data` tiene `x-rows` `{id:"funnel",label:"Embudo"}`; las 2 tasas `x-unit:"pct"`, `x-additive:false`, `x-agg-default:"avg"`; los 4 conteos `count`; `nota` sin `x-role`. (b) response_time: `x-rows` `{id:"tiempos",...}`; `tiempo_respuesta_promedio_ms` `ms` no aditiva avg; `tiempo_respuesta_promedio_horas` `h` no aditiva avg; `metodo` sin rol. (c) escenario STUB de la spec ("STUB valida": `params_recibidos:{from:"2026-09-25T00:00:00Z"}`) sobre funnel y "campo nuevo de n8n no rompe" (`data:{sesiones_totales:10,campo_nuevo_de_n8n:"x"}`).
- **GREEN**:
  ```ts
  // obs.ts (agregar)
  obs__metrics_funnel: envelope(
    rowsRecord("funnel", "Embudo", {
      sesiones_totales: measure("count"), leads_identificados: measure("count"),
      leads_registrados_hubspot: measure("count"), cotizaciones_enviadas: measure("count"),
      tasa_lead_a_registro_pct: pctRate(), tasa_registro_a_cotizacion_pct: pctRate(), nota: text(),
    }),
  ),
  // handoff.ts
  export const handoffContracts: Record<string, z.ZodType> = {
    handoff__handoffs_response_time: envelope(
      rowsRecord("tiempos", "Tiempos de respuesta", {
        tareas_analizadas: measure("count"), tareas_sin_fecha_completado: measure("count"),
        tiempo_respuesta_promedio_ms: measure("ms", { agg: "avg", additive: false }),
        tiempo_respuesta_promedio_horas: measure("h", { agg: "avg", additive: false }),
        metodo: text(),
      }),
    ),
  };
  ```
  Sumar `handoffContracts` a `OUTPUT_CONTRACTS`.
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratos de funnel y tiempos de respuesta de handoffs`

#### [x] L1-07 — Contrato `crm__pipeline_stats` (flag de polaridad invertida) (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-05 (pipeline), MOC-08 (`pagina_completa`). **Depende de**: L1-06
- **Archivos**: crear `contracts/crm.ts`; modificar `index.ts`, `fixtures.ts`, `contracts.test.ts`.
- **RED**: fixture (forma `live-shapes.md` "crm__pipeline_stats": `por_etapa` con claves mezcladas `"123456"` y `closedwon`, `deals_por_moneda:{MXN:3}`, `pagina_completa:true`); tests: (a) escenario spec "flag con polaridad invertida": `getProp(json,"data","pagina_completa")` → `x-flag:"partial"` y `x-partial-when:false`; (b) row sets: ids `["por_etapa","por_moneda"]` con rutas `data.por_etapa`, `data.deals_por_moneda`; `por_etapa` `x-key` `{name:"etapa","x-role":"dimension"}` y valor con `count` (`count`) y `monto` (`mxn`, aditiva: sin `x-additive`); `por_moneda` valor escalar `count`; (c) la fixture tiene `por_etapa` objeto (no array); (d) `alerta_moneda_mixta` es string opcional (valida ausente y presente).
- **GREEN**:
  ```ts
  export const crmContracts: Record<string, z.ZodType> = {
    crm__pipeline_stats: envelope(obj({
      total_deals_en_pagina: measure("count"),
      monto_total: measure("mxn"),
      moneda_detectada: dimension(),
      deals_por_moneda: rowsMap("por_moneda", "Deals por moneda", { name: "moneda", role: "dimension" }, measure("count")),
      alerta_moneda_mixta: text(),   // solo aparece si hay mezcla
      por_etapa: rowsMap("por_etapa", "Por etapa", { name: "etapa", role: "dimension" }, obj({ count: measure("count"), monto: measure("mxn") })),
      pagina_completa: partialFlag(false), // n8n agrega solo la 1.ª página (100 deals)
      nota: text(),
    })),
  };
  ```
  (`data` es `obj`, **no** record: el spec no define record en pipeline; R-08.)
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contrato crm__pipeline_stats`

#### [x] L1-08 — Contrato `obs__metrics_latency` (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-05 (latency), MOC-08 (`muestra.parcial`). **Depende de**: L1-07
- **Archivos**: modificar `contracts/obs.ts`, `fixtures.ts`, `contracts.test.ts`.
- **RED**: fixture (forma `live-shapes.md` "obs__metrics_latency": 1–2 workflows; `muestra:{ejecuciones_leidas,mas_antigua,parcial}`; `clasificacion_a_respuesta_por_ruta:{SERVICIO:{cantidad,promedio_s,p50_s,p90_s,max_s},…}`). Tests: row sets ids `["respuesta_por_mensaje","por_ruta"]` rutas `data.respuesta_por_mensaje`, `data.clasificacion_a_respuesta_por_ruta`; el item tiene (anidado) `respuesta_por_mensaje.p50_s` con `x-unit:"s"`, `x-additive:false`; `muestra.parcial` con `x-flag:"partial"` (sin `x-partial-when`); `muestra.mas_antigua` `x-role:"time"`; `por_ruta` valor con las 5 métricas; `descartadas_por_rafaga` `count`; `eventos_leidos` `count`.
- **GREEN** (agregar a `obsContracts`):
  ```ts
  obs__metrics_latency: envelope(obj({
    rango: rango(),
    respuesta_por_mensaje: rowsArray("respuesta_por_mensaje", "Latencia por workflow", obj({
      workflow: dimension(), workflow_id: dimension(),
      respuesta_por_mensaje: statsS().nullish(),     // columnas "respuesta_por_mensaje.p50_s", …
      descartadas_por_rafaga: measure("count"),
      muestra: muestra({ ejecuciones_leidas: measure("count"), mas_antigua: time() }),
      error: text(),
    })),
    clasificacion_a_respuesta_por_ruta: rowsMap("por_ruta", "Clasificación → respuesta por ruta", { name: "ruta", role: "dimension" }, statsS()),
    eventos_leidos: measure("count"),
    nota: text(),
  })),
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contrato obs__metrics_latency`

#### [x] L1-09 — Contratos `obs__errors_list` y `obs__ai_runs` (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-05 (errors, ai_runs), MOC-08. **Depende de**: L1-08
- **Archivos**: modificar `contracts/obs.ts`, `fixtures.ts`, `contracts.test.ts`, `jsonSchemaUtils.ts` (si falta `itemsOf`).
- **RED**: fixtures sintéticas (`live-shapes.md`): errors con `por_workflow:{"WF-API | Obs · Errores":2}` (clave con `|` y `·`), `errores:[{execution_id,workflow,workflow_id,inicio,fin,modo,nodo_con_error,mensaje}]`, `muestra:{ejecuciones_con_error_leidas:2,parcial:true}`; ai_runs con 1 agente, `errores_modelo_principal:{"timeout largo":2}`, `ultimas:[{execution_id,inicio,estado,duracion_ms:1200,uso_respaldo:false,error_modelo_principal:null}]`. Tests: (a) errors: row sets `["errores","por_workflow"]` (rutas `data.errores`, `data.por_workflow`); item: `inicio`/`fin` `time`, `workflow`/`modo`/`nodo_con_error`/`execution_id` `dimension`, `mensaje` sin `x-role`; `muestra.parcial` `x-flag:"partial"`; `total` count. (b) ai_runs: row set `por_agente` (`data.por_agente`, label "Agentes"); `duracion.p50_s` `s` no aditiva; `tasa_respaldo_pct` `pct` no aditiva; `muestra.parcial` flag; **`ultimas` y `errores_modelo_principal` NO tienen `x-rows` en todo su subárbol** (R-07; recorrer con `walk`/`flatX`); `errores_modelo_principal` valida `{"x":2}` y rechaza `"x"`.
- **GREEN** (agregar a `obsContracts`; imports: `rowsArray`, `partialFlag` no hace falta, `dimension`, `time`, `z`):
  ```ts
  obs__errors_list: envelope(obj({
    rango: rango(),
    total: measure("count"),
    por_workflow: rowsMap("por_workflow", "Errores por workflow", { name: "workflow", role: "dimension" }, measure("count")),
    errores: rowsArray("errores", "Errores", obj({
      execution_id: dimension(), workflow: dimension(), workflow_id: dimension(),
      inicio: time(), fin: time(), modo: dimension(), nodo_con_error: dimension(), mensaje: text(),
    })),
    muestra: muestra({ ejecuciones_con_error_leidas: measure("count") }),
    nota: text(),
  })),
  obs__ai_runs: envelope(obj({
    rango: rango(),
    por_agente: rowsArray("por_agente", "Agentes", obj({
      agente: dimension(), workflow_id: dimension(),
      corridas: measure("count"), exitosas: measure("count"), fallidas: measure("count"),
      duracion: statsS().nullish(),
      usaron_modelo_de_respaldo: measure("count"), tasa_respaldo_pct: pctRate(),
      errores_modelo_principal: z.record(z.string(), z.number().nullable()).nullish(), // SIN x-rows (R-07)
      ultimas: z.array(obj({})).nullish(),                                              // SIN x-rows (R-07)
      muestra: muestra({ corridas_leidas: measure("count") }),
      error: text(),
    })),
    nota: text(),
  })),
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratos obs__errors_list y obs__ai_runs`

#### [x] L1-10 — Contratos `conversations__sessions_active` y `conversations__intents_distribution` (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-05, MOC-04 (escenario "error embebido"), R-12. **Depende de**: L1-09
- **Archivos**: crear `contracts/conversations.ts`; modificar `index.ts`, `fixtures.ts`, `contracts.test.ts`.
- **RED**: fixtures (`live-shapes.md`): sessions_active `{items:[{_id,session_id:"sesion-0001",telefono:"+520000000001",contact_id:null,etapa:"SERVICIO",etapa_detalle:null,estado_fsm:"CLASIFICADO",sla:"SLA_BREACHED",excepcion:null,desenlace:null,iniciado_en:"…-06:00",ultimo_evento_en:"…-06:00"}],total:1,ventana_horas:24}`; intents `{items:[{intencion:"SERVICIO",periodo:null,count:10},{intencion:null,periodo:null,count:2}],total:12,group_by:null}`. Tests: (a) sessions_active: row set único `items` (label "Sesiones"); `session_id` tiene `x-role:"dimension"` **y** `x-pii:true`; `telefono` `x-pii:true`; `etapa/etapa_detalle/estado_fsm/sla` `dimension`; `ultimo_evento_en` `time`; `ventana_horas` `x-unit:"h"`; (b) escenario spec "error embebido en ok:true": `{ok:true,data:{items:[],total:0,error:"HubSpot 401"},trace_id:"t"}` valida contra sessions_active; (c) intents: row set `items` (label "Intenciones"); `periodo` `x-role:"time"` y `x-tz:"utc"` y **sin** `x-grain`; `intencion:null` valida; `count` `count`; (d) la fixture vieja `{total, sesiones:[…]}` **no** provee `items` (test negativo documentando el desalineo del mock viejo: con el row-set-presence check de L1-04 sobre esa forma → falla).
- **GREEN**:
  ```ts
  export const conversationsContracts: Record<string, z.ZodType> = {
    conversations__sessions_active: envelope(obj({
      items: rowsArray("items", "Sesiones", sessionRow()),
      total: measure("count"),
      ventana_horas: measure("h", { agg: "max", additive: false }),
    })),
    conversations__intents_distribution: envelope(obj({
      items: rowsArray("items", "Intenciones", obj({
        intencion: dimension(),                 // puede venir null → el front lo agrupa como "(sin dato)"
        periodo: time({ tz: "utc" }),           // con group_by sale de $dateTrunc UTC; grano no conocido estáticamente → sin x-grain
        count: measure("count"),
      })),
      total: measure("count"),
      group_by: text(),
    })),
  };
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratos de sesiones activas e intenciones`

#### [x] L1-11 — Contrato `delivery__deliveries_list` (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-05 (deliveries), MOC-08 (PII y `truncado`), R-12. **Depende de**: L1-10
- **Archivos**: crear `contracts/delivery.ts`; modificar `index.ts`, `fixtures.ts`, `contracts.test.ts`.
- **RED**: fixture (`live-shapes.md` "delivery__deliveries_list": `por_accion`, `por_desenlace`, 2 `entregas` con `respuesta:"respuesta sintética"`, `truncado:false`). Tests: (a) escenario spec "PII marcada": en `items` de `entregas`, `telefono` y `respuesta` tienen `x-pii:true`; `session_id` tiene `x-pii:true` y `x-role:"dimension"` (R-12); (b) `truncado` `x-flag:"partial"`; (c) row sets `["entregas","por_accion","por_desenlace"]` (rutas `data.entregas`, `data.por_accion`, `data.por_desenlace`); mapas con `x-key` `{name:"accion"|"desenlace","x-role":"dimension"}`; `timestamp` `time`; `accion`/`desenlace` `dimension`; (d) `desenlace:null` valida.
- **GREEN**:
  ```ts
  export const deliveryContracts: Record<string, z.ZodType> = {
    delivery__deliveries_list: envelope(obj({
      rango: rango(),
      total: measure("count"), sesiones: measure("count"),
      por_accion: rowsMap("por_accion", "Por acción", { name: "accion", role: "dimension" }, measure("count")),
      por_desenlace: rowsMap("por_desenlace", "Por desenlace", { name: "desenlace", role: "dimension" }, measure("count")),
      entregas: rowsArray("entregas", "Entregas", obj({
        timestamp: time(), session_id: dimension({ pii: true }), telefono: piiText(),
        accion: dimension(), desenlace: dimension(), respuesta: piiText(),   // texto del bot al cliente
      })),
      truncado: partialFlag(),    // máx 200 filas
      nota: text(),
    })),
  };
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contrato delivery__deliveries_list`

#### [x] L1-12 — `contracts/index.ts` completo: 72 opacas, `outputSchemaFor` y exhaustividad (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-06, R-10/R-11/R-13. **Depende de**: L1-11
- **Archivos**: modificar `contracts/index.ts`, `contracts/contracts.test.ts`.
- **RED**: agregar a `contracts.test.ts` (imports: `opsCatalog`, `toolNameFor`, `READ_ONLY_TOOLS`, `KNOWN_WRITE_TOOLS`, `opaqueContract`, `OUTPUT_CONTRACTS`, `OPAQUE_TOOLS`, `outputSchemaFor`):
  1. toda lectura de `READ_ONLY_TOOLS` está en `OUTPUT_CONTRACTS` **XOR** `OPAQUE_TOOLS` (mensaje con el nombre: `${name}: debe estar en OUTPUT_CONTRACTS o en OPAQUE_TOOLS`; y otro mensaje distinto "duplicada" si está en ambas) — **ROJO ahora**: faltan 72.
  2. ni `OUTPUT_CONTRACTS` ni `OPAQUE_TOOLS` referencian tools inexistentes (`allTools` del catálogo) ni escrituras (`KNOWN_WRITE_TOOLS`).
  3. todo motivo es string no vacío; **todo** `OPAQUE_TOOLS` motivo ∈ prefijos válidos: `pendiente L6`, `STUB:`, `TXT:`, `forma no observada`.
  4. las 10 tools de MOC-05 están en `OUTPUT_CONTRACTS` (`for (const n of TEN) assert.ok(n in OUTPUT_CONTRACTS)` — superconjunto, para que L6 no lo rompa).
  5. escritura → `outputSchemaFor("handoff__handoffs_create") === opaqueContract` y su JSON tiene `x-shape:"opaque"` en la raíz; lectura opaca (`crm__owners_list`) → `opaqueContract`; contratada → el mismo objeto de `OUTPUT_CONTRACTS`; nombre inexistente: `assert.throws(() => outputSchemaFor("no__existe"), { message: "Tool desconocida: no__existe" })`.
  6. `const L6_CLOSED = false;` y `test("(cierre L6) ninguna opaca dice 'pendiente L6'", { skip: !L6_CLOSED }, …)` (se activa en L6-10).
- **GREEN** — `contracts/index.ts` (completo):
  ```ts
  import type { z } from "zod/v4";
  import { opsCatalog } from "../opsCatalog.js";
  import { opaqueContract } from "../outputContracts.js";
  import { toolNameFor } from "../toolName.js";
  import { conversationsContracts } from "./conversations.js";
  import { crmContracts } from "./crm.js";
  import { deliveryContracts } from "./delivery.js";
  import { handoffContracts } from "./handoff.js";
  import { obsContracts } from "./obs.js";

  /** Lecturas CON contrato. Una tool nueva con contrato aparece sola en el constructor. */
  export const OUTPUT_CONTRACTS: Record<string, z.ZodType> = {
    ...conversationsContracts, ...crmContracts, ...deliveryContracts, ...handoffContracts, ...obsContracts,
  };

  const PEND = "pendiente L6";
  const STUB = "STUB: n8n no implementó la op";
  const TXT = "TXT: catálogo sin sentido de gráfico";
  const REG = "TXT: registro único que requiere id (sin sentido de gráfico)";

  /** Lecturas SIN contrato, con motivo. Las escrituras NO se listan (opacas implícitas). 82 lecturas − 10 contratadas = 72. */
  export const OPAQUE_TOOLS: Record<string, string> = {
    // conversations (8)
    conversations__sessions_list: PEND, conversations__sessions_get: REG, conversations__sessions_timeline: REG,
    conversations__sessions_history: REG, conversations__sessions_state: REG,
    conversations__intents_classifications: PEND, conversations__intents_misroutes: PEND, conversations__intents_classify: STUB,
    // handoff (5)
    handoff__handoffs_list: PEND, handoff__handoffs_get: REG, handoff__handoffs_stats: PEND,
    handoff__handoffs_sentiment_trend: PEND, handoff__handoffs_error_rate: PEND,
    // followup (5)
    followup__followups_list: PEND, followup__followups_no_quote_sent: PEND, followup__followups_missing_folio: PEND,
    followup__workorders_get: REG, followup__workorders_status_timeline: REG,
    // intake (8)
    intake__intakes_list: PEND, intake__intakes_get: REG, intake__intakes_incomplete: PEND, intake__exceptions_list: PEND,
    intake__catalog_services: TXT, intake__catalog_services_search: TXT, intake__routing_advisor: TXT, intake__intakes_checklist: PEND,
    // crm (15)
    crm__contacts_by_phone: REG, crm__contacts_by_email: REG, crm__contacts_summary: PEND, crm__contacts_conversations: PEND,
    crm__owners_list: TXT, crm__owners_slack: REG, crm__phone_normalize: REG,
    crm__contacts_notes_list: PEND, crm__contacts_tasks_list: PEND, crm__contacts_calls_list: PEND, crm__contacts_emails_list: PEND,
    crm__tickets_list: PEND, crm__tickets_get: REG, crm__deals_list: PEND, crm__deals_get: REG,
    // faq (3)
    faq__faq_search: TXT, faq__faq_unanswered: PEND, faq__faq_coverage: PEND,
    // plates (5) + vehicles (4)
    plates__plates_calculate: STUB, plates__plates_catalog: STUB, plates__plates_variants: STUB, plates__plates_blocked: STUB, plates__images_get_analysis: STUB,
    vehicles__vehicles_calculate: STUB, vehicles__vehicles_market_range: STUB, vehicles__vehicles_purposes: STUB, vehicles__vehicles_normalize: STUB,
    // delivery (4)
    delivery__quotes_get: STUB, delivery__quotes_pdf: STUB, delivery__emails_list: STUB, delivery__quotes_time_to_quote: PEND,
    // obs (4)
    obs__metrics_conversion: STUB, obs__flow_health: PEND, obs__flow_failures: PEND, obs__flow_failure_hotspots: PEND,
    // jira (5) + confluence (4) + jobs (2)
    jira__projects_list: PEND, jira__issues_search: PEND, jira__issue_get: TXT, jira__issue_comments_list: PEND, jira__project_statuses: TXT,
    confluence__spaces_list: TXT, confluence__pages_search: TXT, confluence__page_get: TXT, confluence__page_children_list: TXT,
    jobs__jobs_get: STUB, jobs__jobs_list: STUB,
  };

  const KNOWN = new Set(opsCatalog.flatMap((d) => d.ops.map((o) => toolNameFor(d.name, o.op))));

  /** Contrato si existe; opaco si es lectura sin contrato o escritura; lanza si el nombre no está en el catálogo. */
  export function outputSchemaFor(toolName: string): z.ZodType {
    const contract = OUTPUT_CONTRACTS[toolName];
    if (contract) return contract;
    if (KNOWN.has(toolName)) return opaqueContract;
    throw new Error(`Tool desconocida: ${toolName}`);
  }
  ```
  Crear antes los archivos que faltan para el `import` (`crm.ts` de L1-07, `handoff.ts` de L1-06 ya existen).
- **Aceptación**: los 6 grupos verdes. Si el XOR falla por una tool no listada → **contar contra `readOnlyOps.ts` real** (82), nunca contra `live-shapes.md`; si el recuento no da 72 + 10, reportar.
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `import type { z }` solo para tipos (en runtime no se necesita); no reexportar nada desde `outputContracts.ts` (ciclo ESM, R-11).
- **Commit**: `feat(mcp): contracts/index con opacas explícitas y outputSchemaFor`

#### [x] L1-13 — Migrar `registerTools.ts` a `registerTool` + `structuredContent`; reescribir `registerTools.test.ts` (MCP)
- **Repo/rama**: MCP · **Cubre**: MTR-01, MTR-02, MTR-03, R-14/R-15. **Depende de**: L1-12
- **Archivos**: modificar `MCP/src/registerTools.ts`, reescribir `MCP/src/registerTools.test.ts`.
- **RED**: reescribir el test (el fake expone **solo** `registerTool(name, config, cb)`; las annotations se leen de `config.annotations`). Mantener el patrón de env + `await import` del archivo actual. Código base `design.md §2.8`; casos (todos deben salir rojos porque el código llama `server.tool`):
  1. registra exactamente una tool por op (`opsCatalog` total, ≥95), cada una con `config.annotations.readOnlyHint` booleano y `config.outputSchema` definido.
  2. con params (`crm__contacts_by_phone`): `config.inputSchema` **es** (`assert.equal`) el `params` de su op en `opsCatalog`; `outputSchema` definido; `readOnlyHint === true`.
  3. sin params (`crm__owners_list`, que tiene `params: {}`; **no** usar `conversations__sessions_active`: tiene el param `hours`, ver R-19): `Object.hasOwn(config, "inputSchema") === false` y `await cb({}, {})` no lanza.
  4. `READ_ONLY_TOOLS` → `readOnlyHint:true`; `KNOWN_WRITE_TOOLS` → `false`.
  5. fake cuyo método `tool` lanza `Error("deprecated")`: `registerTools(fake)` no lanza.
  6. éxito: `call` falso → `{ok:true,data:{items:[],total:0,ventana_horas:24},trace_id:"t",took_ms:5}`; `res.structuredContent` deepEqual `JSON.parse(res.content[0].text)`, `res.isError === false`.
  7. error: `{ok:false,error:"timeout",trace_id:"t"}` → `isError:true`, `structuredContent.ok === false`, `content[0].text` contiene `"timeout"`.
  8. async: `{ok:true,job_id:"j1",data:{}}` → `structuredContent.job_id === "j1"`, `isError:false`; y la `description` de `vehicles__vehicles_market_range` contiene `"Operación asíncrona"`.
  9. `toCallToolResult({ok:false,error:"boom",trace_id:"t",took_ms:undefined})` → `"took_ms" in structuredContent === false`.
- **GREEN** — `registerTools.ts` (código completo de `design.md §2.7`, copiarlo tal cual):
  ```ts
  import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
  import { outputSchemaFor } from "./contracts/index.js";
  import { callN8n, type N8nResponse } from "./n8nClient.js";
  import { opsCatalog } from "./opsCatalog.js";
  import { isReadOnlyTool } from "./readOnlyOps.js";
  import { toolNameFor } from "./toolName.js";

  export type CallN8n = (domain: string, op: string, params: Record<string, unknown>) => Promise<N8nResponse>;

  /** content[0].text = envelope pretty-printed (compat dashboard viejo y chat IA); structuredContent = MISMO envelope JSON-limpio. */
  export function toCallToolResult(result: N8nResponse) {
    const text = JSON.stringify(result, null, 2);
    return { content: [{ type: "text" as const, text }], structuredContent: JSON.parse(text) as Record<string, unknown>, isError: !result.ok };
  }

  export function registerTools(server: McpServer, call: CallN8n = callN8n): void {
    for (const domain of opsCatalog) {
      for (const opDef of domain.ops) {
        const toolName = toolNameFor(domain.name, opDef.op);
        const description = opDef.async
          ? `${opDef.description}\n\n⚠️ Operación asíncrona: si la respuesta trae "job_id", consultar jobs__jobs_get con ese id hasta que el status sea "done" o "error".`
          : opDef.description;
        const config = { description, outputSchema: outputSchemaFor(toolName), annotations: { readOnlyHint: isReadOnlyTool(toolName) } };
        const handle = async (args: Record<string, unknown>) => toCallToolResult(await call(domain.name, opDef.op, args));
        // Con inputSchema el callback recibe (args, extra); sin inputSchema recibe (extra). Se conserva la rama.
        if (Object.keys(opDef.params).length > 0) server.registerTool(toolName, { ...config, inputSchema: opDef.params }, (args) => handle(args as Record<string, unknown>));
        else server.registerTool(toolName, config, () => handle({}));
      }
    }
  }
  ```
  **Antes de pisar el archivo, leer el actual** y conservar el texto exacto de la nota asíncrona (copiarla del código vigente, no de este ejemplo, si difieren).
- **Aceptación**: los 9 casos verdes; `npm run typecheck` verde.
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: (a) `inputSchema` sigue siendo la raw shape **zod v3** de `opsCatalog` y `outputSchema` zod v4: el SDK los normaliza por separado (probado en L0-03); no convertir `opsCatalog`; (b) si TS rechaza el tipo de `outputSchema`, castear en esa sola línea (`as never`) con comentario; (c) `src/index.ts` y `src/httpServer.ts` **no se tocan** (siguen `registerTools(server)`).
- **Commit**: `feat(mcp): registerTool con outputSchema y structuredContent`

#### [x] L1-14 — Pruebas de extremo a extremo por `InMemoryTransport` con `registerTools` (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-04 (end-to-end), MOC-05 (`tools/list` de las 10), MTR-02 (STUB/`{error}` sin `isError`), MTR-04 (texto idéntico). **Depende de**: L1-13
- **Archivos**: modificar `MCP/src/outputContracts.test.ts` (agregar `process.env…` + `await import("./registerTools.js")` **al principio del archivo**, después de los imports estáticos).
- **RED/GREEN** (deberían pasar de entrada si L1-05…L1-13 están bien; si no, el bug está en contratos/registro y se arregla acá). Helper (código `design.md §2.9`): `connect()` crea `McpServer`, `registerTools(server, async () => nextEnv)`, par `InMemoryTransport`, `Client`; `await client.listTools()` antes de llamar (cachea validadores del **cliente**: valida también del lado cliente). Casos:
  1. `tools/list` devuelve las 95 tools, **todas** con `outputSchema`; las 10 contratadas tienen ≥1 nodo con `x-rows` y ≥1 con `x-role` (usar `flatX`/`walk`); toda no contratada tiene `x-shape:"opaque"` en la raíz.
  2. Por cada una de las 10 × cada entrada de `EDGE_DATA` (STUB, `{}`, error embebido, solo error, `found:false`) y `data:null`: `callTool({name,arguments:{}})` → `res.isError` **falsy** y `structuredContent.ok === true`.
  3. Escenario spec "STUB no pasa a isError": `data:{mensaje:"TODO",params_recibidos:{},motivo_bloqueo:"x"}` en `obs__metrics_funnel` → `isError` falsy y `structuredContent.data.mensaje === "TODO"`.
  4. Escenario spec "`{error}` embebido": `{items:[],total:0,error:"n8n 500"}` → `structuredContent.data.error === "n8n 500"`.
  5. Cada fixture de `CONTRACT_FIXTURES` (las 10) como `{ok:true,data,trace_id:"t",took_ms:1}` → `isError` falsy y `structuredContent` deepEqual `JSON.parse(content[0].text)`.
  6. `{ok:false,error:"timeout",trace_id:"t"}` → `isError:true` (el SDK no valida el schema en errores).
  7. **MTR-04**: `res.content[0].text === JSON.stringify(env, null, 2)` (2 espacios) para una respuesta ok.
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: el test llama a 10×6 tools: es rápido (sin red); `arguments:{}` alcanza (los params de estas 10 son opcionales). Si alguna tool exige args, pasar los mínimos del `inputSchema`.
- **Commit**: `test(mcp): e2e de contratos con registerTools (STUB/error sin isError)`

#### [x] L1-15 — Mock alineado a las formas reales + `mock/fixtures.test.ts` (MCP)
- **Repo/rama**: MCP · **Cubre**: MOC-09, R-17. **Depende de**: L1-14
- **Archivos**: modificar `MCP/mock/fixtures.ts`; crear `MCP/mock/fixtures.test.ts`; agregar `mock/fixtures.test.ts` a `scripts.test`.
- **RED**: `mock/fixtures.test.ts` (importa `../src/contracts/index.js`, `../src/contracts/jsonSchemaUtils.js`, `../src/opsCatalog.js`, `../src/toolName.js`, `./fixtures.js`). Para cada tool de `OUTPUT_CONTRACTS` que sea una de las 10: clave `dominio.op` (buscar en `opsCatalog` la op cuyo `toolNameFor` coincide), `const data = fixtures[key]({})`, `OUTPUT_CONTRACTS[tool].safeParse({ok:true,data,trace_id:"t"}).success === true` **y** cada ruta de `rowSetPaths(toJson(schema))` existe (no `undefined/null`) en `data` (escenario spec "fixture desalineada falla"). Escenarios spec: `fixtures["crm.pipeline.stats"]({})` → `data.por_etapa` es objeto **no array**; `fixtures["conversations.sessions.active"]({})` tiene `items` (y no `sesiones`). **ROJO**: el mock actual tiene formas viejas.
- **GREEN** (`mock/fixtures.ts`, código `design.md §2.12`):
  ```ts
  import { CONTRACT_FIXTURES } from "../src/contracts/fixtures.js";
  import { opsCatalog } from "../src/opsCatalog.js";
  import { toolNameFor } from "../src/toolName.js";

  function liveFixtures(): Record<string, (p: Record<string, unknown>) => unknown> {
    const out: Record<string, (p: Record<string, unknown>) => unknown> = {};
    for (const d of opsCatalog) for (const o of d.ops) {
      const fx = CONTRACT_FIXTURES[toolNameFor(d.name, o.op)];
      if (fx?.length) out[`${d.name}.${o.op}`] = () => structuredClone(fx[0]);
    }
    return out;
  }
  // En el objeto `fixtures` existente, AL FINAL: `...liveFixtures(),` (pisa las formas viejas de las 10 tools).
  ```
  Leer primero `mock/fixtures.ts` (línea ~39: `export const fixtures: Record<…> = { … }`) y agregar el spread como **última** entrada; no borrar las demás ops.
- **Aceptación**: verde; `npm run typecheck` verde (el mock no se tipa: igual no debe romper `src/`).
- **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `src/` **no** debe importar `mock/` (rootDir). El mock importa de `src/` con extensión `.js`. Verificar que `npm run mock` arranca solo si Thomas lo pide (no es parte del checkpoint).
- **Commit**: `feat(mcp): alinear mock a formas reales y validar fixtures contra contratos`

#### [x] L1-16 — Determinismo del registro y compatibilidad (MTR-04) (MCP)
- **Repo/rama**: MCP · **Cubre**: MTR-04. **Depende de**: L1-15
- **Archivos**: modificar `MCP/src/registerTools.test.ts`.
- **RED/GREEN**: (a) dos `McpServer` reales registrados con `registerTools` devuelven el mismo `tools/list` (mismos nombres y mismo `outputSchema` serializado: `JSON.stringify` igual) — escenario "un McpServer por request"; (b) leer `src/index.ts` y `src/httpServer.ts` (Read) y confirmar que siguen llamando `registerTools(server)` con un solo argumento; **no modificarlos** (anotarlo en el reporte).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `test(mcp): registro determinista y compatibilidad de transportes`

#### [x] L1-17 — Checkpoint cruzado: el Dashboard actual sigue verde contra el MCP de la rama (DASH, solo lectura)
- **Repo/rama**: DASH (no se modifica) · **Cubre**: criterio de aceptación L1 ("`mcpGateway.integration.test.ts` sigue verde"). **Depende de**: L1-16
- **Pasos**: con el MCP en `feat/output-contracts` (working tree), correr en `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`: `npm test` y `npm run typecheck`. El test de integración levanta el mock (puerto 44100) y el MCP (48790) desde `../MCP`; los puertos deben estar libres.
- **Aceptación**: DASH `npm test` y `typecheck` verdes (incluido `mcpGateway.integration.test.ts`, que llama `conversations__sessions_active` y espera `ok===true`). Si algo falla: **no tocar el DASH**: reportar el fallo exacto (lo más probable: forma del mock vs contrato).
- **Commit**: ninguno.

### 🛑 PUNTO DE PARADA L1 — checklist de revisión (Claude/Thomas)
- [x] Rama `feat/output-contracts`; **nada** pusheado ni en `main`.
- [x] `outputContracts.ts` exporta exactamente los helpers de MOC-01 (+`pii`); todos los objetos son `looseObject`; ninguna aparición de `additionalProperties:false`; `x-key` usa `x-role`; `x-rows` sin `kind`; flag usa `x-partial-when`; sin `x-contract`.
- [x] `OUTPUT_CONTRACTS` tiene las 10 tools de MOC-05 con los ids de row sets de la tabla; `session_id` y `telefono`/`respuesta` con `x-pii`; flags en latency/errors/ai_runs/deliveries/pipeline.
- [x] `OPAQUE_TOOLS` = 72 entradas; exhaustividad XOR verde; motivos con prefijos válidos.
- [x] `registerTools.ts` usa `registerTool` (cero `server.tool`), `structuredContent` idéntico al texto, `content[0].text` pretty-printed; `index.ts`/`httpServer.ts` intactos.
- [x] `package.json` `test` lista **todos** los `*.test.ts` nuevos (incl. `mock/fixtures.test.ts`); guardián verde.
- [x] `npm test` + `npm run typecheck` verdes en MCP; DASH `npm test` verde contra la rama (L1-17).
- [x] Reporte del lote incluye los `diagnostic` A/B/C del trazador y los desvíos.
- [x] **No mergear a `main`** (deploya a producción): el merge lo decide Thomas tras revisar L1 completo.

---

## LOTE L2 — Catálogo en el servidor del Dashboard (DASH, rama `feat/widget-builder`) · 5 tareas

> Referencias: `specs/tool-catalog/spec.md` (TCT-01…TCT-04), `design.md §3.2`. Tolera MCP viejo.

#### [x] L2-01 — Rama DASH, línea base y piso del SDK `^1.31.0`
- **Repo/rama**: DASH · crear `feat/widget-builder` · **Cubre**: TCT-04. **Depende de**: L1 aprobado
- **Archivos**: crear `server/src/packageFloor.test.ts`; modificar `package.json` y `package-lock.json` (entrada raíz).
- **Pasos**: (1) `git status` en `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`: hoy hay untracked `.atl/`, `.claude/`, `openspec/` (**normal; no tocar ni agregar**); cualquier otro cambio ajeno → parar y reportar. (2) `git switch -c feat/widget-builder`. (3) línea base: `npm test` + `npm run typecheck` verdes.
- **RED**: `server/src/packageFloor.test.ts`:
  ```ts
  import { test } from "node:test";
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { dependencies: Record<string, string> };
  test("piso del SDK del Dashboard ^1.31.0 (TCT-04)", () => {
    assert.equal(pkg.dependencies["@modelcontextprotocol/sdk"], "^1.31.0");
  });
  ```
  → rojo (`^1.12.0`).
- **GREEN**: `package.json` → `"@modelcontextprotocol/sdk": "^1.31.0"`; editar a mano `package-lock.json` `packages[""].dependencies[...]` (NO `npm install`; el instalado ya es 1.31.0).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `chore(server): subir piso del SDK a ^1.31.0`

#### [x] L2-02 — `ToolInfo.outputSchema` (TCT-01)
- **Repo/rama**: DASH · **Cubre**: TCT-01, R-20. **Depende de**: L2-01
- **Archivos**: modificar `server/src/tools.ts`, `server/src/tools.test.ts`.
- **RED** (4 tests nuevos en `tools.test.ts`): (a) MCP nuevo: `toToolInfo({name:"obs__metrics_funnel",description:"d",inputSchema:{type:"object",properties:{}},annotations:{readOnlyHint:true},outputSchema:{type:"object",properties:{data:{"x-rows":{id:"funnel",label:"Embudo"}}}}})` → `info.outputSchema` deepEqual al original y `info.readOnly === true`. (b) MCP viejo: `toToolInfo({name:"crm__owners_list",description:"d"})` → `Object.hasOwn(info,"outputSchema") === false` e `inputSchema` default. (c) `outputSchema:"texto"`, `[1]` y `null` → clave **ausente** en los tres. (d) los tests existentes de `toToolInfo` (deepEqual) siguen pasando sin tocarlos.
- **GREEN** (`design.md §3.2`, con el chequeo de objeto plano de la spec):
  ```ts
  // ToolInfo: agregar  outputSchema?: Record<string, unknown>;   McpTool (interno): outputSchema?: unknown  (R-28: el test (c) pasa "texto"/[1]/null)
  const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  // dentro de toToolInfo, entre inputSchema y readOnly:
  ...(isPlainObject(tool.outputSchema) ? { outputSchema: tool.outputSchema } : {}),
  ```
- **Aceptación**: verde; `npm run typecheck` verde **sin tocar** `web/src/lib/types.ts` (el reexport de `ToolInfo` ya propaga el campo).
- **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(server): exponer outputSchema en ToolInfo`

#### [x] L2-03 — `parseToolResult` prefiere `structuredContent` (TCT-02)
- **Repo/rama**: DASH · **Cubre**: TCT-02. **Depende de**: L2-02
- **Archivos**: modificar `server/src/tools.ts`, `server/src/tools.test.ts`.
- **RED** (5 tests nuevos; los 5 existentes de `parseToolResult` **no se modifican**): (a) `res={structuredContent:{ok:true,data:{n:1},trace_id:"t"},content:[{type:"text",text:"NO-JSON"}]}` → `{ok:true,data:{n:1},trace_id:"t"}`; (b) `{isError:true,structuredContent:{ok:true,data:{}},content:[]}` → `ok:false`; (c) `structuredContent:{foo:1}` + texto `{"ok":true,"data":{}}` → desde el texto; (d) `structuredContent:[1,2]` + texto `{"ok":true}` → `{ok:true}`; (e) `{}` → `{ok:false,error:"Respuesta vacía del MCP"}`.
- **GREEN** (`design.md §3.2`, copiar): `McpCallResult` suma `structuredContent?: unknown`; `isEnvelope` (objeto plano con `typeof ok === "boolean"`); `parseToolResult` usa `structuredContent` si es envelope (aplicando `isError → {...body, ok:false}`) y si no, el camino de texto actual **idéntico**.
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: cuando el SDK del MCP rechaza la salida devuelve `isError:true` con texto plano **sin** `structuredContent` → cae al texto → `{ok:false,error:"Output validation error…"}` (correcto).
- **Commit**: `feat(server): parseToolResult prefiere structuredContent`

#### [x] L2-04 — `GET /api/tools` con MCP viejo y nuevo (TCT-03)
- **Repo/rama**: DASH · **Cubre**: TCT-03. **Depende de**: L2-03
- **Archivos**: modificar `server/src/app.test.ts` (leerlo antes: reusar `setup()`/gateway falso/`TOKEN`).
- **RED/GREEN** (caracterización; debería pasar sin tocar código): (a) gateway falso que lista tools **sin** `outputSchema` → `GET /api/tools` con Bearer válido → 200 y `body.tools.every(t => !("outputSchema" in t))`; (b) gateway que devuelve tools con `outputSchema:{type:"object","x-rows":{id:"i",label:"I"}}` → el JSON conserva `"x-rows"` sin modificarlo. Si (b) falla por `redactSecrets`, reportar (no cambiar la redacción sin consultar).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `test(server): catálogo con MCP viejo y con contratos x-*`

#### [x] L2-05 — Integración real: `outputSchema` visible desde el gateway (TCT-03)
- **Repo/rama**: DASH · **Cubre**: TCT-03 (integración). **Depende de**: L2-04 y L1-17
- **Archivos**: modificar `server/src/mcpGateway.integration.test.ts` (leerlo antes: **no tiene skip**; su `before()` **lanza** si no encuentra el repo `../MCP` o `ANEPSA_MCP_ROOT`. Reutilizar ese `before`/`after` y el helper `gateway()`; no agregar otro mecanismo).
- **RED/GREEN**: agregar 1 test: `listTools()` del gateway real incluye `conversations__sessions_active` con `outputSchema` objeto y algún nodo con `"x-rows"`; y `callTool("conversations__sessions_active", {})` → `ok === true`. **Un único test** (el de row sets idénticos va en L3-26).
- **Aceptación**: verde con el MCP en la rama de L1. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `test(server): integración con MCP que declara outputSchema`

### 🛑 PUNTO DE PARADA L2 — checklist de revisión
- [x] `ToolInfo.outputSchema` solo si objeto plano (no `undefined` explícito); tests viejos de `toToolInfo`/`parseToolResult` **sin modificar** y verdes.
- [x] `parseToolResult`: `structuredContent` solo si envelope; fallback idéntico al previo.
- [x] SDK `^1.31.0` en `package.json` y lock; sin `npm install` espurio.
- [x] `npm test` + `npm run typecheck` verdes; integración verde contra MCP de la rama.
- [x] La app funciona igual contra un MCP **sin** contratos (test L2-04a).

---

## LOTE L3 — Tipos de tablero y pipeline puro (DASH, `feat/widget-builder`) · 26 tareas

> Referencias: `specs/widget-data-pipeline/spec.md` (WDP-01…WDP-12), `specs/board-persistence/spec.md` (BRD-01), `specs/tool-catalog/spec.md` (TCT-06), `design.md §3.4, §4`. **Aplicar R-29…R-47: archivos planos en `web/src/lib/`, API de la spec, avisos con texto literal.** Tests al lado de cada módulo: `web/src/lib/<modulo>.test.ts` (`node:test` + `node:assert/strict`, imports **sin** extensión). Sin React, sin red, sin `Date` zonal para clasificar husos.
> Orden TDD (spec): boardSchema → timeBuckets → aggregate → rowSets → flatten → partial → join → chartModel+formatByUnit → roundedRange → validateWidget → concurrency → runWidget → SLA_BREACHED → test cruzado con el MCP real.

#### [x] L3-01 — `boardLimits.ts` y esquemas de medida/fuente/llave (BRD-01, 1.ª parte)
- **Repo/rama**: DASH · **Cubre**: BRD-01 (parcial), BRD-08 (args), R-22/R-23/R-26/R-44. **Depende de**: L2 aprobado
- **Archivos**: crear `server/src/boardLimits.ts`, `server/src/boardSchema.ts`, `server/src/boardSchema.test.ts`.
- **RED** (`boardSchema.test.ts`, zod v3): `measureSpecSchema`, `sourceSpecSchema`, `keySchema`:
  1. `*` con `agg:"sum"` → falla (mensaje `"*" solo se puede usar con agg "count"`); con `count` valida.
  2. fuente con `args:{from:"2026-10-01T00:00:00Z"}` → falla con mensaje **exacto** `args no puede incluir from/to: el rango lo define el widget` (también con `to`).
  3. `args:{q:"x".repeat(5000)}` → falla, mensaje contiene `args` y `4096` (BRD-08).
  4. `rowSet`: `"data"`, `"data.por_dia"` válidos; `"items"`, `"data.por_agente[].ultimas"`, `"data."` inválidos (R-07).
  5. `alias`: `"a"`, `"fuente_1"` válidos; `"A"`, `"1a"`, 13+ caracteres inválidos. `tool`: `"obs__errors_list"` válido; `"errors_list"` inválido.
  6. medidas con `path` repetido en una fuente → falla `medida repetida: tasa_pct`; 0 medidas → falla; 13 medidas → falla.
  7. `args` ausente → default `{}`.
  8. `keySchema`: `{kind:"time",grain:"day"}` y `{kind:"dimension",by:"intencion"}` válidos; `{kind:"time",grain:"month"}` inválido; `by:""` inválido.
- **GREEN**:
  ```ts
  // boardLimits.ts  (SIN imports: lo importa el front en runtime, ver R-26)
  export const LIMITS = {
    maxBoards: 100, maxWidgetsPerBoard: 50, maxSourcesPerWidget: 6, maxMeasuresPerSource: 12,
    maxNameLen: 80, maxTitleLen: 120, maxLabelLen: 80, maxArgsBytes: 4096, maxBodyBytes: 262_144,
  } as const;
  ```
  ```ts
  // boardSchema.ts (zod v3: import { z } from "zod"; SIN imports de node:*)
  import { z } from "zod";
  import { LIMITS } from "./boardLimits.js";
  export { LIMITS };

  const trimmed = (max: number) => z.string().trim().min(1).max(max);
  export const chartTypeSchema = z.enum(["bar", "line", "pie", "table"]);
  export const aggSchema = z.enum(["sum", "avg", "count", "min", "max", "count_distinct"]);
  export const grainSchema = z.enum(["hour", "day", "week"]);

  export const measureSpecSchema = z
    .object({ path: z.string().min(1).max(200), agg: aggSchema, label: trimmed(LIMITS.maxLabelLen).optional() })
    .superRefine((m, ctx) => {
      if (m.path === "*" && m.agg !== "count") ctx.addIssue({ code: "custom", path: ["agg"], message: '"*" solo se puede usar con agg "count"' });
    });

  const argsSchema = z.record(z.unknown()).superRefine((a, ctx) => {
    if ("from" in a || "to" in a) ctx.addIssue({ code: "custom", message: "args no puede incluir from/to: el rango lo define el widget" });
    if (JSON.stringify(a).length > LIMITS.maxArgsBytes) ctx.addIssue({ code: "custom", message: `args supera el máximo de ${LIMITS.maxArgsBytes} caracteres` });
  }).default({});

  export const sourceSpecSchema = z
    .object({
      alias: z.string().regex(/^[a-z][a-z0-9_]{0,11}$/),
      tool: z.string().regex(/^[a-z0-9]+__[a-z0-9_]+$/),
      args: argsSchema,
      rowSet: z.string().regex(/^data(\.[A-Za-z0-9_]+)*$/),
      keyPath: z.string().min(1).max(200).optional(),
      unpivot: z.boolean().optional(),
      measures: z.array(measureSpecSchema).min(1).max(LIMITS.maxMeasuresPerSource),
    })
    .superRefine((s, ctx) => {
      const seen = new Set<string>();
      s.measures.forEach((m, i) => {
        if (seen.has(m.path)) ctx.addIssue({ code: "custom", path: ["measures", i, "path"], message: `medida repetida: ${m.path}` });
        seen.add(m.path);
      });
    });

  export const keySchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("time"), grain: grainSchema }),
    z.object({ kind: z.literal("dimension"), by: trimmed(60) }),
  ]);
  export const rangeSchema = z.object({ kind: z.literal("relative"), days: z.number().int().min(1).max(90) });
  export const layoutSchema = z.object({ order: z.number().int().min(0), span: z.union([z.literal(1), z.literal(2)]) });
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `.default({})` va **después** del `superRefine`; el módulo **no** importa `node:*` ni nada del servidor (el front lo referencia por tipos y `LIMITS`); en `boardSchema.ts` reexportar con `export { LIMITS }`.
- **Commit**: `feat(server): esquemas de medida, fuente y llave de tableros`

#### [x] L3-02 — Esquemas de widget/tablero/archivo y `boardTypes.ts` (BRD-01, 2.ª parte)
- **Repo/rama**: DASH · **Cubre**: BRD-01, R-22/R-44. **Depende de**: L3-01
- **Archivos**: modificar `server/src/boardSchema.ts` y `boardSchema.test.ts`; crear `web/src/lib/boardTypes.ts`.
- **RED** (agregar): (a) `{name:"Operación",widgets:[]}` valida; (b) ejemplo completo de la spec BRD-01 (widget "Derivación vs. errores por día", 2 fuentes, `layout`) valida y **sin** `id` de widget; (c) widget con 7 fuentes → falla con issue cuyo `path` empieza `["widgets",0,"sources"]`; (d) dos fuentes con `alias:"a"` → falla con mensaje `alias duplicado: a`; (e) `name:"  Op  "` → `"Op"` (trim); `name:""` → falla con `path[0]==="name"`; (f) `chart:"area"` → falla; 51 widgets → falla; (g) `days:0` y `days:91` fallan; `span:3` falla; (h) ids de widget duplicados en la entrada → falla `id de widget duplicado: w_0000000a`; (i) `boardsFileSchema`: `{schemaVersion:2,boards:[]}` falla; `{schemaVersion:1,boards:[{id:"x"}]}` falla; un board completo con `id:"b_8f2a91c3"`, `version:1`, fechas ISO y widgets con `id:"w_91c3aa20"` valida; widget guardado **sin** id falla.
- **GREEN** (continuar `boardSchema.ts`):
  ```ts
  const widgetId = z.string().regex(/^w_[0-9a-f]{8}$/);
  const boardId = z.string().regex(/^b_[0-9a-f]{8}$/);

  export const widgetInputSchema = z
    .object({
      id: widgetId.optional(),                       // el servidor asigna los faltantes
      title: trimmed(LIMITS.maxTitleLen),
      chart: chartTypeSchema,
      range: rangeSchema,
      key: keySchema,
      sources: z.array(sourceSpecSchema).min(1).max(LIMITS.maxSourcesPerWidget),
      layout: layoutSchema,
    })
    .superRefine((w, ctx) => {
      const seen = new Set<string>();
      w.sources.forEach((s, i) => {
        if (seen.has(s.alias)) ctx.addIssue({ code: "custom", path: ["sources", i, "alias"], message: `alias duplicado: ${s.alias}` });
        seen.add(s.alias);
      });
    });
  export const widgetSchema = widgetInputSchema.and(z.object({ id: widgetId }));   // widget ya guardado: id obligatorio

  export const boardInputSchema = z
    .object({ name: trimmed(LIMITS.maxNameLen), widgets: z.array(widgetInputSchema).max(LIMITS.maxWidgetsPerBoard).default([]) })
    .superRefine((b, ctx) => {
      const seen = new Set<string>();
      b.widgets.forEach((w, i) => {
        if (w.id && seen.has(w.id)) ctx.addIssue({ code: "custom", path: ["widgets", i, "id"], message: `id de widget duplicado: ${w.id}` });
        if (w.id) seen.add(w.id);
      });
    });
  export const boardSchema = z.object({
    id: boardId, name: trimmed(LIMITS.maxNameLen), version: z.number().int().min(1),
    createdAt: z.string(), updatedAt: z.string(),
    widgets: z.array(widgetSchema).max(LIMITS.maxWidgetsPerBoard),
  });
  export const boardsFileSchema = z.object({ schemaVersion: z.literal(1), boards: z.array(boardSchema).max(LIMITS.maxBoards) });

  export type ChartType = z.infer<typeof chartTypeSchema>;
  export type AggName = z.infer<typeof aggSchema>;
  export type GrainName = z.infer<typeof grainSchema>;
  export type MeasureSpec = z.infer<typeof measureSpecSchema>;
  export type SourceSpec = z.infer<typeof sourceSpecSchema>;
  export type WidgetKey = z.infer<typeof keySchema>;
  export type WidgetInput = z.infer<typeof widgetInputSchema>;
  export type WidgetConfig = z.infer<typeof widgetSchema>;
  export type BoardInput = z.infer<typeof boardInputSchema>;
  export type Board = z.infer<typeof boardSchema>;
  export type BoardsFile = z.infer<typeof boardsFileSchema>;
  export type BoardSummary = { id: string; name: string; version: number; updatedAt: string; widgetCount: number };
  ```
  `web/src/lib/boardTypes.ts` (solo tipos + `LIMITS`; **no** importar `boardSchema` en runtime):
  ```ts
  export type { AggName, Board, BoardInput, BoardSummary, BoardsFile, ChartType, GrainName, MeasureSpec, SourceSpec, WidgetConfig, WidgetInput, WidgetKey } from "../../../server/src/boardSchema";
  export { LIMITS } from "../../../server/src/boardLimits";
  ```
- **Aceptación**: verde; `npm run typecheck` verde (incluye `web/`). **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: (a) `export { LIMITS }` runtime desde `boardLimits` (sin imports) pero **tipos** desde `boardSchema` con `export type` → el bundle no arrastra zod; (b) en tipos, `args` queda `Record<string, unknown>` y `widgets` obligatorio tras el default.
- **Commit**: `feat(server): esquemas de widget, tablero y archivo de tableros`

#### [x] L3-03 — `timeBuckets.ts` (1/2): `bucketTime`, `grainRank`, `isFinerThan` (WDP-04)
- **Repo/rama**: DASH · **Cubre**: WDP-04, R-35. **Depende de**: L3-02
- **Archivos**: crear `web/src/lib/timeBuckets.ts`, `web/src/lib/timeBuckets.test.ts`.
- **RED** (escenarios literales de la spec): `"2026-10-01T23:30:00-06:00"` → día `"2026-10-01"`, hora `"2026-10-01T23"` (no se corre a UTC); `"2026-10-04"` (domingo) y `"2026-10-05"` (lunes) en semana → `"2026-09-28"` y `"2026-10-05"`; `"2026-10-01"` con `hour` → `null`; inválidos (`null`, `undefined`, `""`, `1790000000000`, `"2026-13-40"`, `"2026-02-30"`) → `null`; `isFinerThan("hour","day")` true, `("day","day")` false, `("week","day")` false, `("hour",undefined)` false; `"2026-10-02T03:00:00Z"` día → `"2026-10-02"` (**no** convierte `Z`, R-35); espacio como separador `"2026-10-01 14:05:00"` hora → `"2026-10-01T14"`.
- **GREEN**:
  ```ts
  export type Grain = "hour" | "day" | "week";
  const RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}))?/;
  const DAY = 86_400_000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const ymd = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
  function validDate(y: number, m: number, d: number): boolean {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  export const grainRank = (g: Grain): number => ({ hour: 0, day: 1, week: 2 })[g];
  export const isFinerThan = (requested: Grain, source: Grain | undefined): boolean => source !== undefined && grainRank(requested) < grainRank(source);

  /** Reloj local del STRING (ignora offset y Z; sin Date zonal). hour→"YYYY-MM-DDTHH"; day→"YYYY-MM-DD"; week→lunes. */
  export function bucketTime(value: unknown, grain: Grain): string | null {
    if (typeof value !== "string") return null;
    const m = RE.exec(value.trim());
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3], h = m[4] !== undefined ? +m[4] : null;
    if (!validDate(y, mo, d) || (h !== null && h > 23)) return null;
    if (grain === "hour") return h === null ? null : `${ymd(y, mo, d)}T${pad(h)}`;
    if (grain === "day") return ymd(y, mo, d);
    const t = Date.UTC(y, mo - 1, d);
    const monday = new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY);
    return ymd(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `Date.UTC` solo para **aritmética de calendario**; nunca `new Date(isoString)` para clasificar.
- **Commit**: `feat(web): bucketTime por reloj local del string`

#### [x] L3-04 — `timeBuckets.ts` (2/2): `formatBucket`, `nextBucket`, `fillBucketRange` (WDP-04/06)
- **Repo/rama**: DASH · **Cubre**: WDP-04 (etiquetas), soporte de WDP-06 (relleno). **Depende de**: L3-03
- **Archivos**: modificar `timeBuckets.ts` y su test.
- **RED**: `formatBucket("2026-10-02T14","hour")` → `"02/10 14:00"`, `("2026-10-02","day")` → `"02/10"`, `("2026-09-28","week")` → `"Sem 28/09"`; `nextBucket("2026-10-31","day")` → `"2026-11-01"`; `("2026-12-31","day")` → `"2027-01-01"`; `("2026-10-01T23","hour")` → `"2026-10-02T00"`; `("2026-09-28","week")` → `"2026-10-05"`; `fillBucketRange("2026-10-01","2026-10-04","day",400)` → 4 claves; `fillBucketRange("2020-01-01","2026-10-01","day",400)` → `null` (excede el máximo); `("2026-10-02T22","2026-10-03T01","hour",400)` → 4 claves.
- **GREEN** (`design.md §4.5`, adaptado):
  ```ts
  const MONTH_DAY = (date: string) => { const [, m, d] = date.split("-"); return `${d}/${m}`; };
  export function formatBucket(bucket: string, grain: Grain): string {
    const [date, hh] = bucket.split("T");
    const base = MONTH_DAY(date);
    return grain === "hour" ? `${base} ${hh}:00` : grain === "week" ? `Sem ${base}` : base;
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
  /** Todas las llaves entre first y last (inclusive) o null si superan `max` (no se rellena). */
  export function fillBucketRange(first: string, last: string, grain: Grain, max: number): string[] | null {
    const out: string[] = [];
    for (let k = first; k <= last; k = nextBucket(k, grain)) { out.push(k); if (out.length > max) return null; }
    return out;
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): formatBucket, nextBucket y fillBucketRange`

#### [x] L3-05 — `aggregate.ts` (1/2): `aggregateValues`, `resolveAgg` (WDP-05)
- **Repo/rama**: DASH · **Cubre**: WDP-05, R-49. **Depende de**: L3-04
- **Archivos**: crear `web/src/lib/aggregate.ts`, `aggregate.test.ts`. (`Column` se importa como **tipo** de `./rowSets`, que se crea en L3-07: para este task crear `rowSets.ts` con **solo** los tipos `Role, Unit, Grain, Column, RowSet, PartialFlag` de la spec — se completa después.)
- **RED**: `[10,null,20,"x",undefined]` → `sum 30`, `avg 15`, `count 2` (escenario literal de la spec: `count` cuenta los **números finitos**, ver R-49); `[null,undefined]` → `sum/avg/min/max` = `null`, `count` = `0`; `["a","b","a",null]` `count_distinct` = `2`; `min`/`max` sobre `[3,1,2]`; `resolveAgg({role:"measure",unit:"pct",additive:false,…},"sum")` → `{agg:"avg",warning:"non_additive_agg"}`; con `additive:true` y `sum` → `{agg:"sum"}`; `resolveAgg(undefined,"sum")` → `{agg:"sum"}`.
- **GREEN**:
  ```ts
  import type { Column } from "./rowSets";
  export type AggName = "sum" | "avg" | "count" | "min" | "max" | "count_distinct";
  const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const present = (v: unknown) => v !== null && v !== undefined && v !== "";

  export function aggregateValues(values: unknown[], agg: AggName): number | null {
    if (agg === "count_distinct") return new Set(values.filter(present).map(String)).size;
    const nums = values.filter(isNum);
    if (agg === "count") return nums.length;                 // R-49: números finitos (escenario de la spec)
    if (nums.length === 0) return null;                      // NUNCA 0 para sum/avg/min/max
    switch (agg) {
      case "sum": return nums.reduce((a, b) => a + b, 0);
      case "avg": return nums.reduce((a, b) => a + b, 0) / nums.length;
      case "min": return Math.min(...nums);
      case "max": return Math.max(...nums);
    }
  }
  export function resolveAgg(col: Column | undefined, requested: AggName): { agg: AggName; warning?: "non_additive_agg" } {
    if (col && col.additive === false && requested === "sum") return { agg: "avg", warning: "non_additive_agg" };
    return { agg: requested };
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: R-49 — la spec dice "count = no nulos" pero su escenario `[10,null,20,"x",undefined]` exige 2; se implementa el escenario en `aggregateValues` y el conteo de no-nulos "real" vive en `aggregateRows` (siguiente tarea). Anotarlo en el reporte (Q-08).
- **Commit**: `feat(web): aggregateValues y resolveAgg`

#### [x] L3-06 — `aggregate.ts` (2/2): `aggregateRows` (WDP-05)
- **Repo/rama**: DASH · **Cubre**: WDP-05. **Depende de**: L3-05
- **Archivos**: modificar `aggregate.ts` y su test (importar `type Row` de `./flatten` aún inexistente → definir `type Row = Record<string, unknown>` **local** en `aggregate.ts` y que `flatten.ts` lo reexporte luego).
- **RED**: filas `[{d:"x",n:1},{d:"x",n:2},{d:null,n:9}]`, `keyOf = r => (r.d as string | null)`, medida `{path:"n",agg:"sum"}` → `keys:["x"]`, `values.get("x")` deepEqual `{n:3}`, `dropped:1`, `multi.n === true`; 3 filas con llave `"a"` y `{path:"*",agg:"count"}` → `values.get("a")["*"] === 3`; `keys` en orden de **primera aparición**; medida con todos `null` y `sum` → `null` (no 0); `count` de una columna de strings con un `null` → cuenta solo no-nulos (`["a",null,"b"]` → 2); grupo con 1 sola fila → `multi.n` ausente/false.
- **GREEN**:
  ```ts
  export type Row = Record<string, unknown>;
  export function aggregateRows(
    rows: Row[], keyOf: (row: Row) => string | null, measures: { path: string; agg: AggName }[],
  ): { keys: string[]; values: Map<string, Record<string, number | null>>; dropped: number; multi: Record<string, boolean> } {
    const groups = new Map<string, Row[]>();
    let dropped = 0;
    for (const r of rows) {
      const k = keyOf(r);
      if (k === null) { dropped++; continue; }
      let g = groups.get(k);
      if (!g) groups.set(k, (g = []));
      g.push(r);
    }
    const values = new Map<string, Record<string, number | null>>();
    const multi: Record<string, boolean> = {};
    for (const [k, g] of groups) {
      const out: Record<string, number | null> = {};
      for (const m of measures) {
        if (g.length > 1) multi[m.path] = true;
        if (m.path === "*") { out[m.path] = m.agg === "count" ? g.length : null; continue; }
        const col = g.map((r) => r[m.path]);
        out[m.path] = m.agg === "count" ? col.filter(present).length : aggregateValues(col, m.agg);
      }
      values.set(k, out);
    }
    return { keys: [...groups.keys()], values, dropped, multi };
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): aggregateRows con descarte de filas sin llave`

#### [x] L3-07 — `rowSets.ts` (1/3): tipos, fixtures y `extractRowSets` para arrays (WDP-01)
- **Repo/rama**: DASH · **Cubre**: WDP-01 (array, anyOf, opaco), R-02/R-03/R-07. **Depende de**: L3-06
- **Archivos**: modificar `web/src/lib/rowSets.ts`; crear `web/src/lib/pipelineFixtures.ts` (builders + schemas, **no es test**) y `web/src/lib/rowSets.test.ts`.
- **RED**: primero `pipelineFixtures.ts` con **builders que imitan la salida de zod v4** (x-* a nivel de propiedad junto al `anyOf`):
  ```ts
  type J = Record<string, unknown>;
  const nul = { type: "null" };
  export const num = (x: J = {}): J => ({ anyOf: [{ type: "number" }, nul], ...x });
  export const str = (x: J = {}): J => ({ anyOf: [{ type: "string" }, nul], ...x });
  export const measureN = (unit: string, x: J = {}): J => num({ "x-role": "measure", "x-unit": unit, ...x });
  export const rate = (unit = "pct", agg = "avg"): J => measureN(unit, { "x-agg-default": agg, "x-additive": false });
  export const dim = (x: J = {}): J => str({ "x-role": "dimension", ...x });
  export const timeS = (x: J = {}): J => str({ "x-role": "time", ...x });
  export const objN = (properties: J, x: J = {}): J => ({ anyOf: [{ type: "object", properties, additionalProperties: {} }, nul], ...x });
  export const arrN = (id: string, label: string, item: J): J => ({ anyOf: [{ type: "array", items: { type: "object", properties: item, additionalProperties: {} } }, nul], "x-rows": { id, label } });
  export const mapN = (id: string, label: string, key: J, value: J): J => ({
    anyOf: [{ type: "object", propertyNames: { type: "string" }, additionalProperties: value }, nul], "x-rows": { id, label }, "x-key": key });
  export const recN = (id: string, label: string, properties: J): J => objN(properties, { "x-rows": { id, label } });
  export const envSchema = (data: J): J => ({ type: "object", properties: { ok: { type: "boolean" }, data }, additionalProperties: {} });
  export const opaqueSchema: J = { type: "object", "x-shape": "opaque", properties: { ok: { type: "boolean" } } };
  ```
  Y `handoffRateSchema = envSchema(recN("resumen","Resumen",{ sesiones: measureN("count"), tasa_derivacion_pct: rate(), por_dia: mapN("por_dia","Por día",{name:"dia","x-role":"time","x-grain":"day","x-tz":"cdmx"}, {type:"object",properties:{sesiones:measureN("count"),tasa_pct:rate()},additionalProperties:{}}), motivos_de_derivacion: mapN("motivos","Motivos",{name:"motivo","x-role":"dimension"}, measureN("count")), nota: str() }))` y un `sessionsActiveSchema = envSchema(objN({ items: arrN("items","Sesiones",{ etapa: dim(), ultimo_evento_en: timeS(), telefono: dim({"x-pii":true}) }), total: measureN("count") }))`.
  Tests (`rowSets.test.ts`): (a) escenario "array `items`": 1 row set `{id:"items",path:"data.items",kind:"array"}`, 3 columnas, `telefono.pii === true`; (b) `anyOf` con null: `data` como `{anyOf:[{type:"object",properties:{…},"x-rows":{…}},{type:"null"}]}` con `x-rows` **dentro de la rama** → lo encuentra igual (ambas posiciones); (c) opaco `opaqueSchema` y `undefined` → `[]`; (d) schema sin `data` → `[]`; (e) columna anidada `respuesta_por_mensaje.p50_s` (item con objeto anidado; `path:"respuesta_por_mensaje.p50_s"`, `name:"p50_s"`, `unit:"s"`, `additive:false`, `agg:"avg"`); (f) array dentro de la fila (`ultimas:{type:"array"}`) **no** aparece como columna ni row set; (g) leaf con `x-flag` no es columna; (h) columnas sin rol (`nota`) existen con `role:null`; (i) `label === humanizeKey(name)`; `additive` por defecto `true` si falta `x-additive`; `numericString` desde `x-numeric-string`.
- **GREEN** — `rowSets.ts` (completar; tipos de la spec ya definidos en L3-05):
  ```ts
  import type { AggName } from "./aggregate";
  import { humanizeKey } from "./format";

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
  ```
  Dejar `extractRowSets` con soporte **solo de arrays** en esta tarea (map/record en L3-08); estructura final del recorrido (completa en L3-08):
  ```ts
  export function extractRowSets(schema: Json | undefined): RowSet[] {
    const root = unwrap(schema);
    if (!root || root["x-shape"] === "opaque") return [];
    const data = unwrap(isObj(root.properties) ? root.properties.data : undefined);
    if (!data) return [];
    const out: RowSet[] = [];
    visit(data, ["data"], 0, out, new Set());
    return out;
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: R-03 — el tipo de row set **se deriva** (no hay `kind` en `x-rows`); dimensión `anyOf:[string,number,boolean]` anidado se resuelve porque `unwrap` itera.
- **Commit**: `feat(web): extractRowSets para arrays y fixtures de schema`

#### [x] L3-08 — `rowSets.ts` (2/3): mapas, records, duplicados y profundidad (WDP-01)
- **Repo/rama**: DASH · **Cubre**: WDP-01 (map, record, dup), R-07. **Depende de**: L3-07
- **Archivos**: modificar `rowSets.ts` y `rowSets.test.ts`.
- **RED**: (a) **mapa con clave de tiempo** (`por_dia`): `kind:"map"`, `keyColumn.role==="time"`, `keyColumn.grain==="day"`, `keyColumn.tz==="cdmx"`, columnas `[sesiones,tasa_pct]` con `tasa_pct` `additive:false`, `unit:"pct"`, `agg:"avg"`; (b) **mapa de escalares** (`motivos_de_derivacion`): `columns` = `[{path:"valor",name:"valor",role:"measure",unit:"count"}]`; con `x-value-name:"n"` la columna se llama `n`; (c) **record con mapas anidados** (handoff_rate): 2+ row sets: `resumen` (`path:"data"`, `kind:"record"`, solo columnas **escalares** — `nota` con `role:null` incluida, `por_dia` no) y `por_dia` (`path:"data.por_dia"`), `motivos` (`data.motivos_de_derivacion`); (d) no se desciende dentro de array/map buscando otros row sets (un array con un hijo `x-rows` → solo el array); (e) id duplicado: dos nodos `x-rows.id === "items"` → `assert.throws(() => extractRowSets(s), { message: "row set duplicado: items" })`; (f) profundidad: row set a nivel 7 no se extrae (límite 6).
- **GREEN** — `visit` + `buildRowSet` (agregar):
  ```ts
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
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `z.looseObject` emite `additionalProperties:{}` (objeto vacío) también en **records**: lo que distingue un mapa es `x-key` + `additionalProperties` objeto; el `typeOf` de un mapa es `"object"` sin `properties`.
- **Commit**: `feat(web): extractRowSets para mapas y records`

#### [x] L3-09 — `rowSets.ts` (3/3): `contractState`, `extractPartialFlags`, `readRequiresOneOf`, `allowedAggs`, `resolveKeyColumn` (WDP-02)
- **Repo/rama**: DASH · **Cubre**: WDP-02. **Depende de**: L3-08
- **Archivos**: modificar `rowSets.ts` y `rowSets.test.ts`.
- **RED**: (a) `contractState({readOnly:false,outputSchema:{…}})` → `{buildable:false,reason:"write",message:"No es de solo lectura"}`; (b) `{readOnly:true}` → `reason:"no_contract"`, `message:"Esta tool aún no declara contrato"`; (c) `outputSchema:opaqueSchema` → `reason:"opaque"`, `message:"Sin contrato de datos todavía"`; (d) schema sin row sets → `reason:"no_rowsets"`, `message:"No expone filas para graficar"`; (e) `handoffRateSchema` → `{buildable:true}`; (f) `allowedAggs`: medida aditiva → `["sum","avg","min","max","count"]`; no aditiva → `["avg","min","max","count"]`; `dimension` y `time` → `["count","count_distinct"]`; `role:null` → `[]`; (g) `extractPartialFlags` con `pagina_completa` (`x-flag:"partial"`,`x-partial-when:false`), `next_cursor` (`"non-null"`) y `muestra.parcial` sin `when` → `[{path:"pagina_completa",when:false},{path:"next_cursor",when:"non-null"},{path:"muestra.parcial",when:true}]` en ese orden; dentro de un array la ruta lleva `[]` (`"respuesta_por_mensaje[].muestra.parcial"`); (h) `readRequiresOneOf` con la clave en la raíz → `[["session_id","phone"]]`, sin la clave → `[]`; (i) `resolveKeyColumn`: map con keyColumn time → la keyColumn; array sin `keyPath` → 1.ª columna `time`; con `keyPath:"inicio"` → esa; dimensión por `name === by`; no existe → `undefined`.
- **GREEN** (agregar a `rowSets.ts`):
  ```ts
  export type ContractState =
    | { buildable: true }
    | { buildable: false; reason: "write" | "no_contract" | "opaque" | "no_rowsets"; message: string };
  export function contractState(info: { readOnly: boolean; outputSchema?: Record<string, unknown> }): ContractState {
    if (!info.readOnly) return { buildable: false, reason: "write", message: "No es de solo lectura" };
    if (!info.outputSchema) return { buildable: false, reason: "no_contract", message: "Esta tool aún no declara contrato" };
    if (info.outputSchema["x-shape"] === "opaque") return { buildable: false, reason: "opaque", message: "Sin contrato de datos todavía" };
    let sets: RowSet[] = [];
    try { sets = extractRowSets(info.outputSchema); } catch { /* contrato roto: no graficable */ }
    return sets.length ? { buildable: true } : { buildable: false, reason: "no_rowsets", message: "No expone filas para graficar" };
  }
  export function readRequiresOneOf(schema: Record<string, unknown> | undefined): string[][] {
    const v = unwrap(schema)?.["x-requires-one-of"];
    return Array.isArray(v) ? (v as unknown[]).filter(Array.isArray).map((g) => (g as unknown[]).map(String)) : [];
  }
  export function allowedAggs(col: Column): AggName[] {
    if (col.role === "measure") return col.additive ? ["sum", "avg", "min", "max", "count"] : ["avg", "min", "max", "count"];
    if (col.role === "dimension" || col.role === "time") return ["count", "count_distinct"];
    return [];
  }
  export function resolveKeyColumn(rs: RowSet, keyKind: "time" | "dimension", opts: { keyPath?: string; by?: string }): Column | undefined {
    const all = rs.keyColumn ? [rs.keyColumn, ...rs.columns] : rs.columns;
    if (opts.keyPath) return all.find((c) => c.path === opts.keyPath);
    if (keyKind === "time") return rs.keyColumn?.role === "time" ? rs.keyColumn : rs.columns.find((c) => c.role === "time");
    return all.find((c) => c.name === opts.by);
  }
  // extractPartialFlags: recorre properties de `data`; hoja con x-flag:"partial" → {path, when}; objetos anidados: prefijo "a.b";
  // arrays con items objeto: prefijo `${path}[]`. when = x-partial-when (false | "non-null") o true por defecto. No se desciende en mapas.
  ```
  Implementar `extractPartialFlags` con ese comentario como contrato (código en `design.md §4.3 collectFlags` como inspiración, pero con rutas **punteadas** relativas a `data` y sufijo `[]`, no arrays de segmentos).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): contractState, flags parciales, aggs permitidas y llave`

#### [x] L3-10 — `flatten.ts` (1/2): `getByPath`, `toNumber`, `flattenRows` (WDP-03)
- **Repo/rama**: DASH · **Cubre**: WDP-03, R-42. **Depende de**: L3-09
- **Archivos**: crear `web/src/lib/flatten.ts`, `flatten.test.ts`.
- **RED** (escenarios de la spec; row sets construidos con `extractRowSets(handoffRateSchema)` etc. o a mano): (a) mapa `por_dia` **desordenado** → `[{dia:"2026-10-01",sesiones:20,tasa_pct:15},{dia:"2026-09-29",sesiones:18,tasa_pct:11.1}]` (mismo orden de entrada); (b) array anidado `por_agente:[{agente:"A",duracion:{p50_s:2.5,p90_s:4}}]` → `[{agente:"A","duracion.p50_s":2.5,"duracion.p90_s":4}]`; (c) `null` preservado (`intencion:null,periodo:null`); (d) mapa de escalares `motivos_de_derivacion:{DECISION_DEL_BOT:18}` → `[{motivo:"DECISION_DEL_BOT",valor:18}]`; (e) nodo faltante/vacío/equivocado: `{data:{}}`, `{data:null}`, `{}`, `{data:{items:"x"}}` con row set `data.items` → `[]` sin lanzar; (f) record: una fila solo con columnas con rol (la `nota` sin rol no entra); (g) elementos no-objeto en un array se saltan; (h) `getByPath({data:{por_dia:{a:1}}},"data.por_dia")` → `{a:1}` y ruta inexistente → `undefined`; (i) `toNumber("12.5")`→12.5, `" 25 "`→25, `""`→null, `"abc"`→null, `"1,5"`→null (la coma NO), `NaN`/`Infinity`→null, `null`→null, `7`→7.
- **GREEN**:
  ```ts
  import type { Row } from "./aggregate";
  import type { Column, RowSet } from "./rowSets";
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
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `getByPath` con ruta `"data"` sobre `{data:…}`; **un mapa nunca ordena** (el orden lo da el join); `cols[0]` en mapas de escalares es la columna `valor` (o `x-value-name`).
- **Commit**: `feat(web): flattenRows para array, mapa y record`

#### [x] L3-11 — `flatten.ts` (2/2): `numericString` y `unpivotRows` (WDP-03)
- **Repo/rama**: DASH · **Cubre**: WDP-03 (monto string, despivotado). **Depende de**: L3-10
- **Archivos**: modificar `flatten.ts` y `flatten.test.ts`.
- **RED**: (a) `items:[{amount:"1234.50"},{amount:"abc"},{amount:null}]` con columna `numericString:true` → `1234.5`, `null`, `null`; (b) despivotado: fila del funnel `{sesiones_totales:100,leads_identificados:40,tasa_lead_a_registro_pct:50}` + columnas + `paths:["sesiones_totales","leads_identificados"]` → `[{metrica:"Sesiones totales",valor:100,unidad:"count"},{metrica:"Leads identificados",valor:40,unidad:"count"}]`; (c) path inexistente → fila con `valor:null`, `unidad:null`; (d) valor string numérico en despivotado → `toNumber`.
- **GREEN**:
  ```ts
  import { humanizeKey } from "./format";
  /** Record de 1 fila → una fila por medida pedida (para barras "una por medida"). La llave es `metrica`, la medida `valor`. */
  export function unpivotRows(row: Row, columns: Column[], paths: string[]): Row[] {
    return paths.map((p) => {
      const col = columns.find((c) => c.path === p);
      return { metrica: col?.label ?? humanizeKey(p), valor: toNumber(row[p]), unidad: col?.unit ?? null };
    });
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): despivotado de records y medidas string`

#### [x] L3-12 — `partial.ts`: `detectPartial`, `detectPartialByName`, `classifyResult` (WDP-07)
- **Repo/rama**: DASH · **Cubre**: WDP-07. **Depende de**: L3-11
- **Archivos**: crear `web/src/lib/partial.ts`, `partial.test.ts`. (Leer `web/src/lib/types.ts` para el tipo `ToolResult`.)
- **RED** (escenarios de la spec): `{muestra:{parcial:true}}` + `[{path:"muestra.parcial",when:true}]` → true; `{pagina_completa:false}` + `when:false` → true y con `true` → false; `{por_agente:[{muestra:{parcial:false}},{muestra:{parcial:true}}]}` + path `"por_agente[].muestra.parcial"` → true; `{next_cursor:"abc"}` / `{next_cursor:null}` / `""` con `"non-null"` → true / false / false; `flags=[]` → false; `detectPartialByName({truncado:true})` → true, también `muestra.parcial===true`, `muestra_parcial===true`, `pagina_completa===false`, `next_cursor:"x"`; `classifyResult` (6 casos de la spec: `failed("timeout")`, `stub`, `data_error("HubSpot 401")`, `not_found`, `empty`, `ok`) más `{ok:false}` sin error → `message:"Error desconocido"`, `data:null` → `empty`, y el **orden** (un resultado `ok:false` con data stub sigue siendo `failed`).
- **GREEN**:
  ```ts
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
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `detectPartial` recibe **`data`** (no el envelope) y las rutas son relativas a `data`. `detectPartialByName` se usa **solo** si el schema no trae ningún flag.
- **Commit**: `feat(web): parcialidad y clasificación de resultados`

#### [x] L3-13 — `join.ts` (1/2): unión de llaves, orden, huecos `null` y relleno (WDP-06)
- **Repo/rama**: DASH · **Cubre**: WDP-06 reglas 1–4, R-32/R-34. **Depende de**: L3-12
- **Archivos**: crear `web/src/lib/join.ts`, `join.test.ts`.
- **RED** (escenarios de la spec; builder de test `inp(alias, keys, vals, extra?)` que arma un `JoinInput`): (a) **3 fuentes con huecos (día)**: A `10-01,10-02`, B `10-02,10-03`, C `10-03` → filas `["2026-10-01","2026-10-02","2026-10-03"]`; en `10-01` B y C `null`; en `10-03` A `null`; **ningún 0** donde faltaba el dato (`assert.equal(row.values[sB], null)`); (b) un valor `0` real se conserva como `0` (no se confunde con hueco); (c) relleno: llaves `10-01` y `10-04` → 4 filas, `10-02`/`10-03` con todas las series `null`; (d) rango enorme `2020-01-01`…`2026-10-01` → solo 2 filas y aviso `bucket_span_too_large` (info, mensaje exacto `El rango tiene demasiados intervalos: se omitió el relleno de huecos`); (e) `fillGaps:false` no rellena; (f) dimensión ordenada por total desc de la 1.ª serie con datos: `{SERVICIO:70,FAQ:30,CIERRE:90}` → `["CIERRE","SERVICIO","FAQ"]`; llaves con valor `null` al final; desempate `localeCompare("es")`; (g) `inputs=[]` → `rows:[]`, `series:[]`, sin avisos, sin lanzar; (h) `time` ordena ascendente aunque las claves lleguen desordenadas; (i) `hasKey:false` → sus series con todo `null` y no aporta llaves.
- **GREEN** (tipos de la spec WDP-06 + núcleo):
  ```ts
  import type { Unit } from "./rowSets";
  import { fillBucketRange, type Grain } from "./timeBuckets";

  export const NO_DATA_KEY = "(sin dato)";
  export type WarningCode =
    | "source_no_dimension" | "partial_sample" | "no_overlap" | "tz_mismatch" | "utc_bucket_shift"
    | "mixed_units" | "non_additive_agg" | "approx_agg" | "finer_than_source" | "dropped_no_key"
    | "source_failed" | "source_stub" | "source_empty" | "truncated_keys" | "others_grouped"
    | "pie_first_series_only" | "bucket_span_too_large" | "pii_dimension";
  export type Warning = { code: WarningCode; severity: "info" | "warn"; message: string; source?: string; detail?: Record<string, unknown> };
  export type SeriesMeta = { key: string; alias: string; path: string; label: string; unit?: Unit; additive: boolean; approx?: boolean };
  export type JoinInput = {
    alias: string; hasKey: boolean; keys: string[];
    values: Map<string, Record<string, number | null>>;
    series: SeriesMeta[]; tz?: "utc" | "cdmx"; partial: boolean;
  };
  export type JoinedRow = { key: string; values: Record<string, number | null> };
  export type JoinedTable = {
    keyKind: "time" | "dimension"; keyLabel: string; grain?: Grain;
    rows: JoinedRow[]; series: SeriesMeta[]; warnings: Warning[];
  };
  export type JoinOpts = { keyKind: "time" | "dimension"; keyLabel: string; grain?: Grain; fillGaps?: boolean; maxGapBuckets?: number };

  function sortByFirstSeries(keys: string[], inputs: JoinInput[]): string[] {
    const first = inputs.flatMap((i) => i.series.map((s) => ({ i, s })))
      .find(({ i, s }) => i.keys.some((k) => typeof i.values.get(k)?.[s.path] === "number"));
    const val = (k: string): number | null => { const v = first?.i.values.get(k)?.[first.s.path]; return typeof v === "number" ? v : null; };
    return [...keys].sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va === null && vb === null) return a.localeCompare(b, "es");
      if (va === null) return 1;
      if (vb === null) return -1;
      return vb - va || a.localeCompare(b, "es");
    });
  }

  export function outerJoin(inputs: JoinInput[], opts: JoinOpts): JoinedTable {
    const warnings: Warning[] = [];
    const withKey = inputs.filter((i) => i.hasKey);
    const series = inputs.flatMap((i) => i.series);
    const order: string[] = [];
    const seen = new Set<string>();
    for (const i of withKey) for (const k of i.keys) if (!seen.has(k)) { seen.add(k); order.push(k); }
    let keys = order;
    if (opts.keyKind === "time") {
      keys = [...order].sort();                                  // lexicográfico = cronológico para un mismo grano
      if ((opts.fillGaps ?? true) && opts.grain && keys.length >= 2) {
        const filled = fillBucketRange(keys[0], keys[keys.length - 1], opts.grain, opts.maxGapBuckets ?? 400);
        if (filled) keys = filled;
        else warnings.push({ code: "bucket_span_too_large", severity: "info", message: "El rango tiene demasiados intervalos: se omitió el relleno de huecos" });
      }
    } else keys = sortByFirstSeries(order, withKey);
    const rows: JoinedRow[] = keys.map((key) => {
      const values: Record<string, number | null> = {};
      for (const inp of inputs) {
        const g = inp.hasKey ? inp.values.get(key) : undefined;
        for (const s of inp.series) values[s.key] = g?.[s.path] ?? null;      // `??` conserva 0; ausente → null (NUNCA 0)
      }
      return { key, values };
    });
    // (avisos de la regla 5: se implementan en L3-14)
    return { keyKind: opts.keyKind, keyLabel: opts.keyLabel, ...(opts.grain ? { grain: opts.grain } : {}), rows, series, warnings };
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `g?.[s.path] ?? null` — **no** usar `|| null` (convertiría 0 en null). `JoinInput.values` se indexa por `SeriesMeta.path` (path de la medida), `JoinedRow.values` por `SeriesMeta.key`.
- **Commit**: `feat(web): outerJoin N-ario con huecos null y relleno`

#### [x] L3-14 — `join.ts` (2/2): avisos del cruce con texto exacto (WDP-06 regla 5)
- **Repo/rama**: DASH · **Cubre**: WDP-06 (avisos). **Depende de**: L3-13
- **Archivos**: modificar `join.ts` y `join.test.ts`.
- **RED** (textos **literales**; cada uno con `assert.equal(w.message, …)`, `severity`, `source`): (a) `source_no_dimension` (warn, `source:"b"`): `La fuente b no tiene la dimensión "día": no aporta datos al cruce.` (con `keyLabel:"día"`); (b) `partial_sample` (warn, `source:"b"`): `La fuente b devolvió una muestra parcial: los números pueden estar incompletos.`; (c) `no_overlap` dimensión: A `["x"]`, B `["y"]` → `Las fuentes no tienen ninguna categoría en común.` y la tabla igual tiene 2 filas (full outer); tiempo → `…ningún intervalo en común.`; **intersección de TODAS**: A∩B no vacío pero C disjunto → sí avisa; una sola fuente con llaves → no avisa; (d) `tz_mismatch` (warn) con A `tz:"cdmx"` y B `tz:"utc"` en `keyKind:"time"` → `Las fuentes usan husos distintos (UTC y CDMX): los días pueden estar desfasados hasta 6 h.`; sin `tz` cuenta como `cdmx`; no avisa en `dimension`; (e) `mixed_units` con 2 unidades (`pct` y `count`) → info `Las series usan unidades distintas (pct y count): se dibujan en ejes separados.`; con 3 unidades → **warn** `Hay más de dos unidades distintas (pct, count, ms): solo se dibujan dos ejes.`; series sin `unit` no cuentan; (f) `approx_agg` (info) para una serie `additive:false` con `approx:true`: `La serie "Tasa" es un promedio simple de tasas/percentiles: es aproximada.`; (g) **orden**: los `warn` antes que los `info`, y dentro de cada severidad por orden de aparición.
- **GREEN** (en `outerJoin`, antes del `return`):
  ```ts
  const push = (code: WarningCode, severity: Warning["severity"], message: string, source?: string) =>
    warnings.push({ code, severity, message, ...(source ? { source } : {}) });
  for (const i of inputs) if (!i.hasKey) push("source_no_dimension", "warn", `La fuente ${i.alias} no tiene la dimensión "${opts.keyLabel}": no aporta datos al cruce.`, i.alias);
  for (const i of inputs) if (i.partial) push("partial_sample", "warn", `La fuente ${i.alias} devolvió una muestra parcial: los números pueden estar incompletos.`, i.alias);
  const withKeys = withKey.filter((i) => i.keys.length > 0);
  if (withKeys.length >= 2) {
    const inter = withKeys.map((i) => new Set(i.keys)).reduce((a, b) => new Set([...a].filter((x) => b.has(x))));
    if (inter.size === 0) push("no_overlap", "warn", `Las fuentes no tienen ${opts.keyKind === "time" ? "ningún intervalo" : "ninguna categoría"} en común.`);
  }
  if (opts.keyKind === "time" && new Set(withKey.map((i) => i.tz ?? "cdmx")).size > 1)
    push("tz_mismatch", "warn", "Las fuentes usan husos distintos (UTC y CDMX): los días pueden estar desfasados hasta 6 h.");
  const units = [...new Set(series.map((s) => s.unit).filter((u): u is Unit => !!u))];
  if (units.length === 2) push("mixed_units", "info", `Las series usan unidades distintas (${units[0]} y ${units[1]}): se dibujan en ejes separados.`);
  if (units.length >= 3) push("mixed_units", "warn", `Hay más de dos unidades distintas (${units.join(", ")}): solo se dibujan dos ejes.`);
  for (const s of series) if (s.approx && !s.additive) push("approx_agg", "info", `La serie "${s.label}" es un promedio simple de tasas/percentiles: es aproximada.`, s.alias);
  const sorted = [...warnings.filter((x) => x.severity === "warn"), ...warnings.filter((x) => x.severity === "info")];
  ```
  y devolver `warnings: sorted`.
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): avisos del cruce con textos de contrato`

#### [x] L3-15 — `chartModel.ts` (1/2): `seriesKey`, cartesiano, ejes y vacío (WDP-08)
- **Repo/rama**: DASH · **Cubre**: WDP-08 (cartesian, empty, `seriesKey`), R-31/R-38. **Depende de**: L3-14
- **Archivos**: crear `web/src/lib/chartModel.ts`, `chartModel.test.ts`.
- **RED**: (a) línea con huecos: join por día con una serie `[10,null,30]` → `kind:"cartesian"`, `type:"line"`, `data[1][series.key] === null`; (b) cada dato es `{x:<etiqueta>, [series.key]: valor|null}` con `x = formatBucket(key, grain)` en tiempo (`"01/10"`) y la llave en dimensión; (c) dos unidades (`pct`, `count`) → A `axis:"left"`, B `axis:"right"`, `axes.left.unit==="pct"`, `axes.right?.unit==="count"`; una sola unidad → sin `axes.right`; 3 unidades → la 3.ª también `"right"` (R-32); series sin unidad → `"left"`; (d) `seriesKey("a","respuesta_por_mensaje.p50_s") === "a__respuesta_por_mensaje_p50_s"`; (e) `rows=[]` → `{kind:"empty",reason:"no_rows"}`; `series=[]` con filas → `reason:"no_series"` (se evalúa primero `rows`); (f) dimensión con 40 filas y `maxCategories` default 30 → 30 datos y aviso `truncated_keys` (warn) `Se muestran las primeras 30 de 40 categorías.`; (g) los `warnings` del `JoinedTable` van **primero**, luego los del modelo; (h) `xLabel === joined.keyLabel`; `chart:"bar"` → `type:"bar"`.
- **GREEN**:
  ```ts
  import type { ChartType } from "./boardTypes";
  import type { JoinedTable, Warning } from "./join";
  import type { Unit } from "./rowSets";
  import { formatBucket } from "./timeBuckets";

  export const seriesKey = (alias: string, path: string): string => `${alias}__${path.replace(/[^A-Za-z0-9_]/g, "_")}`;
  type Cell = string | number | null;
  export type SeriesView = { key: string; label: string; unit?: Unit; axis: "left" | "right"; alias: string };
  export type ChartModel =
    | { kind: "cartesian"; type: "bar" | "line"; xLabel: string; data: Array<Record<string, Cell>>; series: SeriesView[];
        axes: { left: { unit?: Unit }; right?: { unit?: Unit } }; warnings: Warning[] }
    | { kind: "pie"; data: Array<{ name: string; value: number }>; unit?: Unit; warnings: Warning[] }
    | { kind: "table"; columns: Array<{ key: string; label: string; unit?: Unit }>; rows: Array<Record<string, Cell>>; truncated: boolean; warnings: Warning[] }
    | { kind: "empty"; reason: "no_rows" | "no_series"; warnings: Warning[] };

  export function buildChartModel(joined: JoinedTable, chart: ChartType, opts: { maxPieSlices?: number; maxCategories?: number; maxTableRows?: number } = {}): ChartModel {
    const warnings: Warning[] = [...joined.warnings];
    if (joined.rows.length === 0) return { kind: "empty", reason: "no_rows", warnings };
    if (joined.series.length === 0) return { kind: "empty", reason: "no_series", warnings };
    const grain = joined.grain ?? "day";
    const xOf = (key: string) => (joined.keyKind === "time" ? formatBucket(key, grain) : key);
    const toRow = (r: JoinedTable["rows"][number]): Record<string, Cell> => ({ x: xOf(r.key), ...r.values });
    if (chart === "pie") return buildPie(joined, warnings, opts, xOf);       // L3-16
    if (chart === "table") return buildTable(joined, warnings, opts, toRow); // L3-16
    // cartesian (bar | line)
    const units: Unit[] = [];
    for (const s of joined.series) if (s.unit && !units.includes(s.unit)) units.push(s.unit);
    const axisOf = (u?: Unit): "left" | "right" => (u === undefined || units.indexOf(u) === 0 ? "left" : "right");
    let rows = joined.rows;
    const max = opts.maxCategories ?? 30;
    if (joined.keyKind === "dimension" && rows.length > max) {
      warnings.push({ code: "truncated_keys", severity: "warn", message: `Se muestran las primeras ${max} de ${rows.length} categorías.` });
      rows = rows.slice(0, max);
    }
    return {
      kind: "cartesian", type: chart, xLabel: joined.keyLabel, data: rows.map(toRow),
      series: joined.series.map((s) => ({ key: s.key, label: s.label, ...(s.unit ? { unit: s.unit } : {}), axis: axisOf(s.unit), alias: s.alias })),
      axes: { left: { ...(units[0] ? { unit: units[0] } : {}) }, ...(units.length > 1 ? { right: { unit: units[1] } } : {}) },
      warnings,
    };
  }
  ```
  En esta tarea `buildPie`/`buildTable` pueden ser stubs que devuelven `{kind:"empty",reason:"no_rows",warnings}` hasta L3-16 (no se testean todavía).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): modelo cartesiano de gráfico`

#### [x] L3-16 — `chartModel.ts` (2/2): torta y tabla (WDP-08)
- **Repo/rama**: DASH · **Cubre**: WDP-08 (pie, table), R-37. **Depende de**: L3-15
- **Archivos**: modificar `chartModel.ts` y `chartModel.test.ts`.
- **RED**: (a) **torta con "Otros"**: 12 categorías positivas, serie aditiva → 8 porciones, la última `name:"Otros"` con la suma de las 5 menores y aviso `others_grouped` (info) `Se agruparon 5 categorías menores en "Otros".`; (b) **torta ignora null/0**: `[5,null,0,3]` → 2 porciones; negativos descartados; ordenadas por valor desc; (c) torta con 2 series → usa la 1.ª y aviso `pie_first_series_only` (info) `La torta solo usa la primera serie.`; (d) todas descartadas → `{kind:"empty",reason:"no_rows"}`; (e) `unit` del modelo = unidad de la 1.ª serie; (f) **R-37**: 12 categorías con serie **no aditiva** (`additive:false`) → 8 porciones **sin** "Otros" (las 8 mayores) y aviso `truncated_keys` (warn) `Se muestran las primeras 8 de 12 categorías.`; (g) `maxPieSlices` configurable; (h) **tabla recortada**: 600 filas → `rows.length === 500`, `truncated === true`; ≤500 → `false`; columnas = `[{key:"x",label:keyLabel}, ...series]` (con `unit`); celdas `null` intactas.
- **GREEN**:
  ```ts
  function buildPie(joined: JoinedTable, warnings: Warning[], opts: { maxPieSlices?: number }, xOf: (k: string) => string): ChartModel {
    const s = joined.series[0];
    if (joined.series.length > 1) warnings.push({ code: "pie_first_series_only", severity: "info", message: "La torta solo usa la primera serie." });
    const items = joined.rows
      .map((r) => ({ name: xOf(r.key), value: r.values[s.key] }))
      .filter((x): x is { name: string; value: number } => typeof x.value === "number" && x.value > 0)
      .sort((a, b) => b.value - a.value);
    if (items.length === 0) return { kind: "empty", reason: "no_rows", warnings };
    const max = opts.maxPieSlices ?? 8;
    let data = items;
    if (items.length > max) {
      if (s.additive) {
        const rest = items.slice(max - 1);
        data = [...items.slice(0, max - 1), { name: "Otros", value: rest.reduce((n, x) => n + x.value, 0) }];
        warnings.push({ code: "others_grouped", severity: "info", message: `Se agruparon ${rest.length} categorías menores en "Otros".` });
      } else {                                   // R-37: no se suman tasas/promedios
        data = items.slice(0, max);
        warnings.push({ code: "truncated_keys", severity: "warn", message: `Se muestran las primeras ${max} de ${items.length} categorías.` });
      }
    }
    return { kind: "pie", data, ...(s.unit ? { unit: s.unit } : {}), warnings };
  }
  function buildTable(joined: JoinedTable, warnings: Warning[], opts: { maxTableRows?: number }, toRow: (r: JoinedTable["rows"][number]) => Record<string, Cell>): ChartModel {
    const max = opts.maxTableRows ?? 500;
    return {
      kind: "table",
      columns: [{ key: "x", label: joined.keyLabel }, ...joined.series.map((s) => ({ key: s.key, label: s.label, ...(s.unit ? { unit: s.unit } : {}) }))],
      rows: joined.rows.slice(0, max).map(toRow), truncated: joined.rows.length > max, warnings,
    };
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): modelos de torta y tabla`

#### [x] L3-17 — `formatByUnit` en `format.ts` (WDP-08)
- **Repo/rama**: DASH · **Cubre**: WDP-08 (`formatByUnit`). **Depende de**: L3-16
- **Archivos**: modificar `web/src/lib/format.ts` y `web/src/lib/format.test.ts` (existe: **agregar** casos, no reescribir).
- **RED**: `formatByUnit(15,"pct")` → `"15%"`; `(2.5,"s")` → `"2.5 s"`; `(null,"mxn")` → `"—"`; `(1500000,"mxn")` → `"$1.5 M"`; `(undefined)`/`NaN`/`Infinity` → `"—"`; `(3,"count")` → `"3"`; `(3,"score")` y `(3)` (sin unidad) → `"3"`; `(500,"ms")` → `"500 ms"`; `(1.5,"h")` → `"1.5 h"`.
- **GREEN**:
  ```ts
  import type { Unit } from "./rowSets";
  export function formatByUnit(value: number | null | undefined, unit?: Unit): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "—";
    switch (unit) {
      case "pct": return `${formatNumber(value)}%`;
      case "mxn": return formatMoney(value);
      case "ms": return formatDuration(value);
      case "s": return formatDuration(value * 1_000);
      case "h": return formatDuration(value * 3_600_000);
      default: return formatNumber(value);   // count / score / sin unidad
    }
  }
  ```
- **Aceptación**: verde (los tests viejos de `format.test.ts` intactos). **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `import type` de `./rowSets` evita el ciclo en runtime (`rowSets` importa `humanizeKey` de `format`).
- **Commit**: `feat(web): formatByUnit`

#### [x] L3-18 — `roundedRange` en `widgets.ts` (TCT-06)
- **Repo/rama**: DASH · **Cubre**: TCT-06, R-41. **Depende de**: L3-17
- **Archivos**: modificar `web/src/lib/widgets.ts` y `widgets.test.ts` (existe: agregar; el test de `lastDays` **no** se toca).
- **RED** (escenarios de la spec): `now1 = new Date("2026-10-02T15:04:05.123Z")` y `now2 = new Date("2026-10-02T15:59:59.000Z")`, ambos con `roundedRange(7, n)` → `{ from:"2026-09-25T16:00:00.000Z", to:"2026-10-02T16:00:00.000Z" }`; en punto `now = 2026-10-02T16:00:00.000Z` con `days=1` → `{ from:"2026-10-01T16:00:00.000Z", to:"2026-10-02T16:00:00.000Z" }`; `lastDays` sigue pasando.
- **GREEN**:
  ```ts
  /** Rango relativo con `to` = próxima frontera de hora UTC ≥ now: misma clave de caché durante toda la hora. */
  export function roundedRange(days: number, now: Date = new Date()): DateRange {
    const to = new Date(now.getTime());
    to.setUTCMinutes(0, 0, 0);
    if (to.getTime() < now.getTime()) to.setUTCHours(to.getUTCHours() + 1);
    return { from: new Date(to.getTime() - days * 86_400_000).toISOString(), to: to.toISOString() };
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): roundedRange para que la caché de lecturas pegue`

#### [x] L3-19 — `validateWidget` (1/2): estructura, catálogo, row sets, medidas (WDP-10)
- **Repo/rama**: DASH · **Cubre**: WDP-10 (parte), R-39. **Depende de**: L3-18
- **Archivos**: crear `web/src/lib/validateWidget.ts`, `validateWidget.test.ts`; ampliar `pipelineFixtures.ts` con `tool(name, outputSchema, over?)` (`ToolInfo`: `{name,domain:name.split("__")[0],description:"",inputSchema:{type:"object",properties:{from:{},to:{}}},outputSchema,readOnly:true,async:false}`), `errorsListSchema` y `widget(over)`/`src(alias,tool,rowSet,measures,extra)` builders de `WidgetInput` (defaults: `title:"W"`, `chart:"line"`, `range:{kind:"relative",days:7}`, `key:{kind:"time",grain:"day"}`, `layout:{order:0,span:1}`).
- **RED**: (a) **widget válido** (ejemplo de la spec BRD-01: handoff_rate `data.por_dia` `tasa_pct` avg + errors `data.errores` `keyPath:"inicio"` `*` count) con catálogo de ambos contratos → `{ok:true,obsolete:false,issues:[]}`; (b) `sum` sobre `tasa_pct` → issue `agg_not_allowed` **error** en `path:"sources.0.measures.0"`; (c) tool de escritura (`readOnly:false`) → `tool_not_readonly` y `ok:false`; (d) tool ausente → `tool_not_found` y `obsolete:true`; (e) 0 fuentes → `no_sources`; 7 fuentes → `too_many_sources` error; alias repetido → `duplicate_alias`; (f) tool sin `outputSchema` → `no_contract`, opaca → `opaque_tool` (ambas `obsolete:true`); (g) `rowSet:"data.items"` inexistente → `rowset_missing` (obsolete); (h) medida con `path` inexistente → `measure_missing` (obsolete); `path:"*"` con `count` OK; `count_distinct` sobre dimensión OK; (i) fuente sin medidas → `no_measures`.
- **GREEN** (esqueleto; lo de llave/args/pie/unpivot/pii va en L3-20):
  ```ts
  import { LIMITS, type WidgetInput } from "./boardTypes";
  import { allowedAggs, contractState, extractRowSets } from "./rowSets";
  import type { ToolInfo } from "./types";

  export type ValidationIssue = {
    code: "no_sources" | "too_many_sources" | "duplicate_alias" | "tool_not_found" | "tool_not_readonly" | "no_contract" | "opaque_tool"
        | "rowset_missing" | "measure_missing" | "key_missing" | "agg_not_allowed" | "no_measures" | "missing_required_args"
        | "pie_needs_dimension" | "unpivot_needs_record" | "pii_dimension";
    severity: "error" | "warning"; path: string; message: string;
  };
  const OBSOLETE = new Set<ValidationIssue["code"]>(["tool_not_found", "no_contract", "opaque_tool", "rowset_missing", "measure_missing", "key_missing"]);

  export function validateWidget(widget: WidgetInput, catalog: ToolInfo[]): { ok: boolean; obsolete: boolean; issues: ValidationIssue[] } {
    const issues: ValidationIssue[] = [];
    const add = (code: ValidationIssue["code"], severity: ValidationIssue["severity"], path: string, message: string) => { issues.push({ code, severity, path, message }); };
    if (widget.sources.length === 0) add("no_sources", "error", "sources", "El widget necesita al menos una fuente.");
    if (widget.sources.length > LIMITS.maxSourcesPerWidget) add("too_many_sources", "error", "sources", `Máximo ${LIMITS.maxSourcesPerWidget} fuentes por widget.`);
    const aliases = new Set<string>();
    widget.sources.forEach((s, i) => {
      const p = `sources.${i}`;
      if (aliases.has(s.alias)) add("duplicate_alias", "error", `${p}.alias`, `Alias repetido: ${s.alias}`);
      aliases.add(s.alias);
      const info = catalog.find((t) => t.name === s.tool);
      if (!info) return add("tool_not_found", "error", `${p}.tool`, `La tool ${s.tool} no está en el catálogo.`);
      if (!info.readOnly) return add("tool_not_readonly", "error", `${p}.tool`, `La tool ${s.tool} no es de solo lectura.`);
      const st = contractState(info);
      if (!st.buildable) return add(st.reason === "opaque" ? "opaque_tool" : st.reason === "no_rowsets" ? "rowset_missing" : "no_contract", "error", `${p}.tool`, st.message);
      const rs = extractRowSets(info.outputSchema).find((r) => r.path === s.rowSet);
      if (!rs) return add("rowset_missing", "error", `${p}.rowSet`, `El conjunto de filas "${s.rowSet}" ya no existe en el contrato.`);
      if (s.measures.length === 0) add("no_measures", "error", `${p}.measures`, `La fuente ${s.alias} necesita al menos una medida.`);
      s.measures.forEach((m, j) => {
        const mp = `${p}.measures.${j}`;
        if (m.path === "*") { if (m.agg !== "count") add("agg_not_allowed", "error", mp, `"${m.agg}" no aplica a "*".`); return; }
        const col = rs.columns.find((c) => c.path === m.path);
        if (!col) return add("measure_missing", "error", mp, `La columna ${m.path} no existe.`);
        if (!allowedAggs(col).includes(m.agg)) add("agg_not_allowed", "error", mp, `"${m.agg}" no aplica a ${m.path}.`);
      });
      // L3-20: llave, args requeridos, unpivot
    });
    // L3-20: pie / key_missing global
    return { ok: !issues.some((x) => x.severity === "error"), obsolete: issues.some((x) => OBSOLETE.has(x.code)), issues };
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): validateWidget (estructura, catálogo y medidas)`

#### [x] L3-20 — `validateWidget` (2/2): llave, args requeridos, torta, despivotado, PII (WDP-10)
- **Repo/rama**: DASH · **Cubre**: WDP-10, R-39, Q-01/Q-05. **Depende de**: L3-19
- **Archivos**: modificar `validateWidget.ts` y `validateWidget.test.ts`.
- **RED**: (a) llave de **tiempo** inexistente en todas las fuentes → `key_missing` **error** y `obsolete:true`; si **otra** fuente sí la tiene → `key_missing` **warning** (y `ok` sigue true); resolución por `keyPath`/`keyColumn`/1.ª columna time (usar `resolveKeyColumn`); (b) llave de dimensión por `name === by`; (c) args: `inputSchema.required:["workflow_id"]` con `s.args={}` → `missing_required_args` error `Falta indicar: workflow_id`; `from`/`to` requeridos **no** cuentan; (d) `x-requires-one-of:[["session_id","phone"]]` (en la raíz del `outputSchema`) con `s.args={}` → mensaje **exacto** `Falta indicar: session_id o phone`; con `s.args={phone:"x"}` → sin issue; (e) `chart:"pie"` con `key.kind==="time"` → warning `pie_needs_dimension`; con `dimension` → ninguno; (f) `unpivot:true` sobre row set `array` → `unpivot_needs_record` error; sobre record OK (y la llave debe ser `{kind:"dimension",by:"metrica"}`: si no → `key_missing` con la regla general de (a): **error** si es la única fuente / ninguna tiene la llave, **warning** si otra fuente sí la tiene); en unpivot las medidas deben ser columnas `measure` (si no → `measure_missing`); (g) **PII**: `key:{kind:"dimension",by:"telefono"}` con la columna `telefono.pii===true` → warning `pii_dimension` con mensaje `La dimensión "Telefono" contiene datos personales.` (usar `col.label`) y `ok` sigue **true**.
- **GREEN** (completar los marcadores `// L3-20`):
  ```ts
  // dentro del forEach de fuentes, tras las medidas:
  const keyCol = s.unpivot ? undefined
    : resolveKeyColumn(rs, widget.key.kind, { keyPath: s.keyPath, by: widget.key.kind === "dimension" ? widget.key.by : undefined });
  const timeOk = widget.key.kind !== "time" || keyCol?.role === "time";
  const hasKey = s.unpivot ? widget.key.kind === "dimension" && widget.key.by === "metrica" : !!keyCol && timeOk;
  keyResults.push({ index: i, ok: hasKey, path: `${p}.keyPath`, alias: s.alias });
  if (widget.key.kind === "dimension" && keyCol?.pii) add("pii_dimension", "warning", `${p}.keyPath`, `La dimensión "${keyCol.label}" contiene datos personales.`);
  if (s.unpivot && rs.kind !== "record") add("unpivot_needs_record", "error", `${p}.unpivot`, `"Despivotar" solo aplica a resúmenes (record).`);
  const required = Array.isArray((info.inputSchema as { required?: unknown }).required) ? ((info.inputSchema as { required: string[] }).required) : [];
  for (const r of required) if (r !== "from" && r !== "to" && (s.args[r] === undefined || s.args[r] === "")) add("missing_required_args", "error", `${p}.args`, `Falta indicar: ${r}`);
  for (const g of readRequiresOneOf(info.outputSchema)) if (!g.some((k) => s.args[k] !== undefined && s.args[k] !== "")) add("missing_required_args", "error", `${p}.args`, `Falta indicar: ${g.join(" o ")}`);
  // al final de validateWidget (fuera del forEach):
  const anyKey = keyResults.some((k) => k.ok);
  for (const k of keyResults) if (!k.ok) add("key_missing", anyKey ? "warning" : "error", k.path, `La fuente ${k.alias} no tiene la llave elegida.`);
  if (widget.chart === "pie" && widget.key.kind === "time") add("pie_needs_dimension", "warning", "chart", "La torta se lee mejor con una dimensión como llave.");
  ```
  (declarar `const keyResults: { index: number; ok: boolean; path: string; alias: string }[] = []` antes del `forEach`; importar `resolveKeyColumn`, `readRequiresOneOf`). Para unpivot: validar que cada medida sea columna `measure` (si no → `measure_missing`).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: Q-01 — el **editor** (L5) no ofrece pii como llave, pero `validateWidget` solo **avisa** (spec); `pie_needs_dimension` según Q-05.
- **Commit**: `feat(web): validateWidget completo (llave, args, PII, torta)`

#### [x] L3-21 — `concurrency.ts`: `mapWithLimit` (WDP-11)
- **Repo/rama**: DASH · **Cubre**: WDP-11. **Depende de**: L3-20
- **Archivos**: crear `web/src/lib/concurrency.ts`, `concurrency.test.ts`.
- **RED**: 6 tareas que miden concurrencia con `limit=2` → máximo simultáneo observado **2** y el resultado conserva el orden de entrada; `[]` → `[]`; `limit=0` y `limit=-3` se tratan como 1 (máx. simultáneo 1); `limit` mayor que los ítems no crea de más; si `fn` lanza, la promesa rechaza con ese error.
- **GREEN**:
  ```ts
  export async function mapWithLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const n = Math.max(1, Math.floor(limit) || 1);
    const out = new Array<R>(items.length);
    let next = 0;
    async function worker(): Promise<void> {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        out[i] = await fn(items[i], i);
      }
    }
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
    return out;
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): mapWithLimit`

#### [x] L3-22 — `runWidget` (1/3): rango/args, llamadas en paralelo y fuentes excluidas (WDP-09 pasos 1–3)
- **Repo/rama**: DASH · **Cubre**: WDP-09 (1–3, 6), R-40. **Depende de**: L3-21
- **Archivos**: crear `web/src/lib/runWidget.ts`, `runWidget.test.ts`; ampliar `pipelineFixtures.ts` con `sentimentTrendSchema` (`envSchema(objN({items: arrN("items","Sentimiento",{periodo: timeS({"x-grain":"day","x-tz":"utc"}), sentimiento: dim(), count: measureN("count")})}))`), `funnelSchema` (`envSchema(recN("funnel","Embudo",{sesiones_totales: measureN("count"), leads_identificados: measureN("count"), tasa_lead_a_registro_pct: rate(), nota: str()}))`) y `catalogFor(...tools)`.
- **RED** (con `callTool` falso inyectado y `now = new Date("2026-10-02T15:04:05Z")`): (a) `callTool` que **lanza** `new Error("red caída")` → `runWidget` **no** lanza; `sources[0].state==="failed"`, `message==="red caída"`, `model.kind==="empty"`; (b) STUB `{ok:true,data:{mensaje:"TODO",params_recibidos:{},motivo_bloqueo:"x"}}` → `state:"stub"` y aviso `source_stub` (warn) `La fuente a todavía no está implementada.`; (c) `{ok:false,error:"timeout"}` → `failed` + `source_failed` (warn) `La fuente a falló: timeout`; `data:{items:[],total:0,error:"HubSpot 401"}` → `data_error` + `La fuente a falló: HubSpot 401`; (d) `{}`/`data:null` y `{found:false}` → `empty`/`not_found` + `source_empty` (info) `La fuente a no devolvió filas.`; (e) **obsoleta**: `rowSet:"data.items"` que ya no existe, o tool fuera del catálogo, o tool sin contrato → `state:"obsolete"`, aviso `source_failed` `La fuente a quedó obsoleta: la tool o el contrato cambiaron.`, y `callTool` **no** se invoca para esa fuente; (f) **rango y args**: `tool` cuyo `inputSchema.properties` declara `from`/`to`, `source.args={workflow_id:"abc"}` → `callTool` recibe `{from:"2026-09-25T16:00:00.000Z",to:"2026-10-02T16:00:00.000Z",workflow_id:"abc"}` (sin `from/to` si el schema no los declara); (g) todas las fuentes excluidas → `model.kind==="empty"` con los avisos; (h) `fetchedAt === now.getTime()`; `sources` respeta el **orden** de `widget.sources`.
- **GREEN** (código base; el bloque marcado se completa en L3-23):
  ```ts
  import type { WidgetInput } from "./boardTypes";
  import { buildChartModel, type ChartModel } from "./chartModel";
  import { outerJoin, type JoinInput, type Warning } from "./join";
  import { classifyResult, type ResultState } from "./partial";
  import { contractState, extractRowSets, type RowSet } from "./rowSets";
  import type { ToolInfo, ToolResult } from "./types";
  import { buildWidgetArgs, roundedRange } from "./widgets";

  export type RunDeps = { catalog: ToolInfo[]; callTool: (tool: string, args: Record<string, unknown>) => Promise<ToolResult>; now?: Date };
  export type SourceRunState = { alias: string; state: ResultState | "obsolete"; partial: boolean; rows: number; message?: string };
  export type WidgetRun = { model: ChartModel; sources: SourceRunState[]; warnings: Warning[]; fetchedAt: number };

  const w = (code: Warning["code"], severity: Warning["severity"], message: string, source?: string): Warning =>
    ({ code, severity, message, ...(source ? { source } : {}) });

  export async function runWidget(widget: WidgetInput, deps: RunDeps): Promise<WidgetRun> {
    const range = roundedRange(widget.range.days, deps.now);
    const warnings: Warning[] = [];
    const states: SourceRunState[] = new Array(widget.sources.length);
    const inputs: JoinInput[] = [];
    const prepared = widget.sources.map((s) => {
      const info = deps.catalog.find((t) => t.name === s.tool);
      let rs: RowSet | undefined;
      if (info && contractState(info).buildable) { try { rs = extractRowSets(info.outputSchema).find((r) => r.path === s.rowSet); } catch { rs = undefined; } }
      return { s, info, rs };
    });
    const results = await Promise.all(prepared.map(async ({ s, info, rs }): Promise<ToolResult | null> => {
      if (!info || !rs) return null;                                     // obsoleta: no se llama
      try { return await deps.callTool(s.tool, { ...buildWidgetArgs(info.inputSchema, range), ...s.args }); }
      catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
    }));
    const usable: { index: number; s: (typeof prepared)[number]["s"]; info: ToolInfo; rs: RowSet; result: ToolResult }[] = [];
    prepared.forEach(({ s, info, rs }, index) => {
      const result = results[index];
      if (!info || !rs || !result) {
        states[index] = { alias: s.alias, state: "obsolete", partial: false, rows: 0 };
        warnings.push(w("source_failed", "warn", `La fuente ${s.alias} quedó obsoleta: la tool o el contrato cambiaron.`, s.alias));
        return;
      }
      const c = classifyResult(result);
      if (c.state === "ok") { usable.push({ index, s, info, rs, result }); return; }
      states[index] = { alias: s.alias, state: c.state, partial: false, rows: 0, ...(c.message ? { message: c.message } : {}) };
      if (c.state === "failed" || c.state === "data_error") warnings.push(w("source_failed", "warn", `La fuente ${s.alias} falló: ${c.message}`, s.alias));
      else if (c.state === "stub") warnings.push(w("source_stub", "warn", `La fuente ${s.alias} todavía no está implementada.`, s.alias));
      else warnings.push(w("source_empty", "info", `La fuente ${s.alias} no devolvió filas.`, s.alias));
    });
    // ── L3-23: por cada `usable`: aplanar, llave, agregar → inputs/states/warnings ──
    const keyKind = widget.key.kind;
    const joined = outerJoin(inputs, { keyKind, keyLabel: keyKind === "time" ? "día" : widget.key.by, ...(keyKind === "time" ? { grain: widget.key.grain } : {}) });
    const model = buildChartModel(joined, widget.chart);
    return { model, sources: states, warnings: [...warnings, ...model.warnings], fetchedAt: (deps.now ?? new Date()).getTime() };
  }
  ```
  (TypeScript: `widget.key.by` solo existe en la rama `dimension`: estructurar con `const key = widget.key;` y `key.kind === "time" ? … : key.by`.)
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: nunca lanzar desde `runWidget` (todo error de fuente es estado + aviso); `source.args` **jamás** trae `from/to` (lo garantiza el schema) y pisa a `buildWidgetArgs` solo en claves no-fecha.
- **Commit**: `feat(web): runWidget — llamadas en paralelo y exclusión de fuentes`

#### [x] L3-23 — `runWidget` (2/3): aplanar → llave → agregar → `JoinInput`; granos y avisos (WDP-09 pasos 4–5)
- **Repo/rama**: DASH · **Cubre**: WDP-09 (4–5), R-36/R-34. **Depende de**: L3-22
- **Archivos**: modificar `runWidget.ts` y `runWidget.test.ts`.
- **RED**: (a) **una fuente falla y la otra dibuja** (spec): A `handoff_rate.por_dia` ok + B `{ok:false,error:"timeout"}` → `model.kind==="cartesian"` con las series de A, `sources[1].state==="failed"`, aviso `La fuente b falló: timeout`; (b) llave **tiempo**: `por_dia` desordenado → eje X ascendente, huecos `null` rellenos; `bucketTime` por reloj local; (c) llave **dimensión** (`by:"intencion"`): `null`/`""` → `(sin dato)`; (d) `count "*"` sobre `errores` con `keyPath:"inicio"` → serie con clave `seriesKey("b","*")` (= `"b___"`) y etiqueta `Filas` (`b · Filas` si hay >1 fuente); (e) `non_additive_agg`: `tasa_pct` con `sum` → se usa `avg` y aviso (info) `La medida "Tasa pct" es una tasa: se usó promedio en lugar de suma.` (o con `label` de la medida); (f) `approx_agg`: dos filas en el mismo bucket con `avg` de `pct` → serie `approx` → aviso de join; (g) `dropped_no_key` (info) `Se descartaron 1 filas de b sin día.` (fila con `inicio:null`); (h) **grano**: `key:{kind:"time",grain:"hour"}` y fuente cuya columna de tiempo tiene `grain:"day"` → aviso `finer_than_source` (warn) `La fuente a ya viene agrupada por día: no se puede abrir por hora.`, **todas** las fuentes se re-bucketizan a día (R-36) y `joined.grain==="day"` (las etiquetas salen como `"01/10"`); ninguna fuente queda fuera; (i) `utc_bucket_shift` (warn) `La fuente c agrupa en UTC pero sus fechas llegan en hora de CDMX: el día puede estar corrido.` cuando la columna es `tz:"utc"`, grano `day`/`week` y algún valor trae offset distinto de `Z`/`+00:00` (con `"2026-10-01"` plano **no** avisa); (j) fuente sin la llave (dimensión inexistente) → `hasKey:false` → aviso `source_no_dimension` del join y serie en `null`; (k) fuente ok pero sin filas tras aplanar → `state:"empty"` + `source_empty`; (l) `partial`: `muestra.parcial:true` con schema que declara el flag → `sources[i].partial===true` (y aviso `partial_sample` del join); sin flags en el schema se usa `detectPartialByName`; (m) prefijo `${alias} · ` en etiquetas solo si hay >1 fuente; (n) `keyLabel` = `hora`/`día`/`semana` o `key.by`.
- **GREEN** (reemplaza el bloque `// ── L3-23 ──` y el final):
  ```ts
  import { aggregateRows, resolveAgg, type AggName } from "./aggregate";
  import { seriesKey } from "./chartModel";
  import { flattenRows, type Row } from "./flatten";
  import { humanizeKey } from "./format";
  import { NO_DATA_KEY, type SeriesMeta } from "./join";
  import { detectPartial, detectPartialByName } from "./partial";
  import { extractPartialFlags, resolveKeyColumn } from "./rowSets";
  import { bucketTime, grainRank, isFinerThan, type Grain } from "./timeBuckets";

  const GRAIN_WORD: Record<Grain, string> = { hour: "hora", day: "día", week: "semana" };
  const hasLocalOffset = (v: unknown) => typeof v === "string" && /[+-]\d{2}:?\d{2}$/.test(v) && !/[+-]00:?00$/.test(v);

  const key = widget.key;
  const timeGrain = key.kind === "time" ? key.grain : null;
  let usedGrain: Grain | null = timeGrain;
  if (timeGrain) for (const u of usable) {
    if (u.s.unpivot) continue;
    const col = resolveKeyColumn(u.rs, "time", { keyPath: u.s.keyPath });
    if (col?.grain && isFinerThan(timeGrain, col.grain)) {
      warnings.push(w("finer_than_source", "warn", `La fuente ${u.s.alias} ya viene agrupada por ${GRAIN_WORD[col.grain]}: no se puede abrir por ${GRAIN_WORD[timeGrain]}.`, u.s.alias));
      if (grainRank(col.grain) > grainRank(usedGrain!)) usedGrain = col.grain;       // R-36: todas al grano más grueso
    }
  }
  const keyLabel = key.kind === "time" ? GRAIN_WORD[usedGrain!] : key.by;
  const prefix = widget.sources.length > 1;

  for (const u of usable) {
    const { s, rs, result, index } = u;
    const flags = extractPartialFlags(u.info.outputSchema);
    const partial = flags.length ? detectPartial(result.data, flags) : detectPartialByName(result.data);
    const rows: Row[] = flattenRows(result, rs);
    if (rows.length === 0) { states[index] = { alias: s.alias, state: "empty", partial, rows: 0 }; warnings.push(w("source_empty", "info", `La fuente ${s.alias} no devolvió filas.`, s.alias)); continue; }
    states[index] = { alias: s.alias, state: "ok", partial, rows: rows.length };

    // (L3-24: aquí entra la rama s.unpivot)
    const built = s.measures.map((m) => {
      const col = m.path === "*" ? undefined : rs.columns.find((c) => c.path === m.path);
      const r: { agg: AggName; warning?: "non_additive_agg" } = m.path === "*" ? { agg: m.agg } : resolveAgg(col, m.agg);
      const label = m.label ?? (m.path === "*" ? "Filas" : col?.label ?? humanizeKey(m.path));
      if (r.warning) warnings.push(w("non_additive_agg", "info", `La medida "${label}" es una tasa: se usó promedio en lugar de suma.`, s.alias));
      const counting = r.agg === "count" || r.agg === "count_distinct";
      const series: SeriesMeta = {
        key: seriesKey(s.alias, m.path), alias: s.alias, path: m.path, label: `${prefix ? `${s.alias} · ` : ""}${label}`,
        ...(counting ? { unit: "count" as const } : col?.unit ? { unit: col.unit } : {}),
        additive: counting || r.agg === "sum",
      };
      return { m, col, agg: r.agg, series };
    });
    const series = built.map((b) => b.series);
    const keyCol = resolveKeyColumn(rs, key.kind, { keyPath: s.keyPath, by: key.kind === "dimension" ? key.by : undefined });
    if (!keyCol || (key.kind === "time" && keyCol.role !== "time")) { inputs.push({ alias: s.alias, hasKey: false, keys: [], values: new Map(), series, partial }); continue; }
    const keyOf = timeGrain
      ? (r: Row) => bucketTime(r[keyCol.path], usedGrain!)
      : (r: Row) => { const v = r[keyCol.path]; return v === null || v === undefined || v === "" ? NO_DATA_KEY : String(v); };
    const agg = aggregateRows(rows, keyOf, built.map((b) => ({ path: b.m.path, agg: b.agg })));
    if (agg.dropped > 0) warnings.push(w("dropped_no_key", "info", `Se descartaron ${agg.dropped} filas de ${s.alias} sin ${keyLabel}.`, s.alias));
    for (const b of built) if (agg.multi[b.m.path] && b.agg === "avg" && b.col && !b.col.additive) b.series.approx = true;
    if (timeGrain && keyCol.tz === "utc" && (usedGrain === "day" || usedGrain === "week") && rows.some((r) => hasLocalOffset(r[keyCol.path])))
      warnings.push(w("utc_bucket_shift", "warn", `La fuente ${s.alias} agrupa en UTC pero sus fechas llegan en hora de CDMX: el día puede estar corrido.`, s.alias));
    inputs.push({ alias: s.alias, hasKey: true, keys: agg.keys, values: agg.values, series, ...(timeGrain ? { tz: keyCol.tz ?? "cdmx" } : {}), partial });
  }
  const joined = outerJoin(inputs, { keyKind: key.kind, keyLabel, ...(usedGrain ? { grain: usedGrain } : {}) });
  ```
  (y el `model`/`return` finales de L3-22 usando `joined`.)
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `states` se llena **por índice** (orden de `widget.sources`); `finer_than_source` (spec: fuente fuera) se reemplaza por **re-bucketizar todo** (decisión de Thomas, R-36) conservando el texto exacto; la regex de offset **no** debe matchear `"2026-10-01"` (probarlo).
- **Commit**: `feat(web): runWidget — pipeline de fuentes, granos y avisos`

#### [x] L3-24 — `runWidget` (3/3): despivotado y cruce de 3 fuentes (WDP-09 escenarios)
- **Repo/rama**: DASH · **Cubre**: WDP-09 (despivotar, cruce 3 fuentes), R-47. **Depende de**: L3-23
- **Archivos**: modificar `runWidget.ts` y `runWidget.test.ts`.
- **RED**: (a) **despivotar funnel**: fuente `obs__metrics_funnel`, `rowSet:"data"`, `unpivot:true`, medidas `sesiones_totales` y `leads_identificados` (`agg:"sum"`), `key:{kind:"dimension",by:"metrica"}`, `chart:"bar"` → `model.kind==="cartesian"`; `model.data` = 2 categorías (`x:"Sesiones totales"`, `x:"Leads identificados"`, en ese orden: valor desc) con **una sola serie** (`key==="a__valor"`, `label:"Valor"`, `unit:"count"`); (b) unidades distintas entre las medidas despivotadas (`count` y `pct`) → serie sin `unit`; (c) `unpivot` con `key.kind:"time"` → fuente `hasKey:false` + `source_no_dimension` (la llave no es `metrica`); (d) **cruce de 3 fuentes por día con una parcial y una en UTC** (spec): A `handoff_rate.por_dia` (cdmx, `tasa_pct` avg), B `errors_list.errores` (`keyPath:"inicio"`, `*` count, `muestra.parcial:true`), C `sentiment_trend.items` (`periodo` utc grano día, `count` sum), `key:{kind:"time",grain:"day"}` → 3 series; avisos incluyen `partial_sample` (source `b`), `tz_mismatch` y `mixed_units` (`pct` y `count`); (e) datos de C con `periodo:"2026-10-01"` (sin offset) **no** disparan `utc_bucket_shift`.
- **GREEN**: en el lugar `// (L3-24: …)`:
  ```ts
  if (s.unpivot) {
    const paths = s.measures.map((m) => m.path);
    const urows: Row[] = unpivotRows(rows[0], rs.columns, paths);
    const units = paths.map((p) => rs.columns.find((c) => c.path === p)?.unit);
    const unit = units.every((x) => x === units[0]) ? units[0] : undefined;                 // R-47
    const series: SeriesMeta = { key: seriesKey(s.alias, "valor"), alias: s.alias, path: "valor", label: `${prefix ? `${s.alias} · ` : ""}Valor`,
      ...(unit ? { unit } : {}), additive: unit === "count" || unit === "mxn" };
    const agg = aggregateRows(urows, (r) => String(r.metrica), [{ path: "valor", agg: "sum" }]);
    const hasKey = key.kind === "dimension" && key.by === "metrica";
    inputs.push({ alias: s.alias, hasKey, keys: hasKey ? agg.keys : [], values: hasKey ? agg.values : new Map(), series: [series], partial });
    continue;
  }
  ```
  (importar `unpivotRows`).
- **Aceptación**: verde (los 5 escenarios). **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: `sum` sobre un único valor por `metrica` no es agregación real (solo ordena/etiqueta); `flattenRows` ya omite columnas sin rol, por eso `rows[0]` trae las medidas.
- **Commit**: `feat(web): runWidget — despivotado y cruce de 3 fuentes`

#### [x] L3-25 — `SLA_BREACHED` en `ENUMS` (WDP-12)
- **Repo/rama**: DASH · **Cubre**: WDP-12, R-43. **Depende de**: L3-24
- **Archivos**: modificar `web/src/lib/widgetViews.ts` y `widgetViews.test.ts` (leer ambos: seguir el patrón de asserts del test existente sobre `Part`).
- **RED**: `toView("sessions-active", { items:[{session_id:"s",telefono:"x",etapa:"SERVICIO",sla:"SLA_BREACHED",ultimo_evento_en:"2026-10-01T10:00:00-06:00"}], total:1, ventana_horas:24 })` → la vista contiene `"Vencido"` y **no** `"Sla breached"`; regresión: `SLA_OK` → `"En tiempo"`, `SLA_WARNING` → `"En riesgo"`.
- **GREEN**: agregar `SLA_BREACHED: "Vencido"` al objeto `ENUMS` (junto a `SLA_OK`/`SLA_WARNING`).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `fix(web): traducir SLA_BREACHED como Vencido`

#### [x] L3-26 — Contrato cruzado: los row sets del MCP real == los de las fixtures del front (integración)
- **Repo/rama**: DASH · **Cubre**: coherencia MOC-05 ↔ WDP-01 (design §6 "evitar deriva"). **Depende de**: L3-25 y L1-17
- **Archivos**: modificar `server/src/mcpGateway.integration.test.ts` (mismo `before`/`after` y helper `gateway()` que los demás tests del archivo; no hay skip).
- **RED/GREEN**: agregar 1 test que, con el gateway real, lista las tools y para cada una de las 10 de MOC-05 compara `extractRowSets(outputSchemaReal).map(r => ({id:r.id,path:r.path,kind:r.kind}))` con la tabla de la spec (ids y rutas de R-08): sessions_active `[items@data.items]`; intents `[items@data.items]`; pipeline `[por_etapa@data.por_etapa, por_moneda@data.deals_por_moneda]`; funnel `[funnel@data]`; response_time `[tiempos@data]`; latency `[respuesta_por_mensaje@data.respuesta_por_mensaje, por_ruta@data.clasificacion_a_respuesta_por_ruta]`; handoff_rate `[resumen@data, por_intencion_inicial@…, por_dia@data.por_dia, motivos@data.motivos_de_derivacion]`; errors `[por_workflow@…, errores@data.errores]` (orden por aparición); ai_runs `[por_agente@data.por_agente]`; deliveries `[por_accion, por_desenlace, entregas]`. Importar `extractRowSets` con ruta relativa **sin extensión** desde `../../web/src/lib/rowSets`. Además: `contractState` de cada una → `{buildable:true}`, y para `plates__plates_catalog` (opaca) → `reason:"opaque"`.
  Si el orden real difiere del esperado, **ordenar por `id` en el test** (no cambiar el contrato). Si un id/ruta difiere de la spec → es un bug del MCP (L1): **reportar**, no ajustar el test.
- **Aceptación**: verde con el MCP de la rama de L1. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `test(server): row sets del MCP real coinciden con la spec`

### 🛑 PUNTO DE PARADA L3 — checklist de revisión
- [x] Un archivo `.ts` + `.test.ts` por módulo en `web/src/lib/` (plano): `timeBuckets, aggregate, rowSets, flatten, partial, join, chartModel, validateWidget, concurrency, runWidget` (+ `pipelineFixtures.ts` de apoyo) y `server/src/boardLimits.ts`, `boardSchema.ts`; **no** existen `args.ts`, `warnings.ts`, `pivotScalars.ts`.
- [x] Textos de avisos **idénticos** a la spec (diff contra `specs/widget-data-pipeline/spec.md` WDP-06/08/09/10).
- [x] Huecos siempre `null` (buscar `?? 0`, `|| 0`, `= 0` en `join/aggregate/flatten/runWidget`: no debe haber ninguno que convierta ausencia en 0).
- [x] `bucketTime` sin `Date` zonal; `seriesKey` sin puntos; `pct` nunca sumado (`resolveAgg`).
- [x] R-36 implementado (re-bucketizado al grano más grueso, aviso con texto exacto); R-37 (torta no aditiva) y R-49 (count) documentados en el reporte.
- [x] `web/src/lib/boardTypes.ts` solo `export type` + `LIMITS`; ningún import runtime de `zod` en `web/`.
- [x] `lastDays` y los tests viejos de `widgets/format/widgetViews` intactos.
- [x] `npm test` + `npm run typecheck` verdes; test cruzado L3-26 verde.

---

## LOTE L4 — Persistencia de tableros y caché de lecturas (DASH server, `feat/widget-builder`) · 10 tareas

> Referencias: `specs/board-persistence/spec.md` (BRD-02…BRD-08), `specs/tool-catalog/spec.md` (TCT-05), `design.md §3.3, §3.5–§3.7`. **Aplicar R-21, R-24, R-25, R-27 (API pública de la spec; capas internas del diseño).** Tests con `node:test` en `server/src/*.test.ts` (el glob de `npm test` los recoge). Directorios temporales: `fs.mkdtemp(path.join(os.tmpdir(), "boards-"))` y limpiar con `rm(dir,{recursive:true,force:true})` en `after()` (Windows: puede dar `EPERM`; usar `{ maxRetries: 3 }`).

#### [x] L4-01 — `BoardStore`, `Mutex` y store en memoria (BRD-02)
- **Repo/rama**: DASH · **Cubre**: BRD-02, BRD-05 (cola), R-25. **Depende de**: L3 aprobado
- **Archivos**: crear `server/src/boardStore.ts`, `server/src/boardStore.test.ts`.
- **RED** (escenarios de la spec, store en memoria con `now = () => 1_790_000_000_000`): (a) crear y leer: `version===1`, `id` matchea `^b_[0-9a-f]{8}$`, `createdAt===updatedAt` (ISO), `get(id)` lo devuelve; (b) `update(id,{name:"B",widgets:[]},1)` → `{status:"ok"}` con `version 2` y `name "B"`, `updatedAt` actualizado (para este caso usar un `now` que avance, p. ej. un contador; con el `now` constante no se observa el cambio); (c) conflicto: board en `version 2`, `update(id,input,1)` → `{status:"conflict", board}` con `board.version===2` y el almacenado **no cambió**; (d) `update("b_00000000",…)` → `{status:"not_found"}`; `remove("b_00000000")` → `false`; `remove(id)` existente → `true` y `get` → `null`; (e) dos widgets sin `id` → ids distintos `^w_[0-9a-f]{8}$`; widgets con `id` conservan el suyo; (f) 100 tableros y un 101.º → `create` rechaza con `Error("limit:boards")`; (g) `list()` devuelve `BoardSummary[]` (`{id,name,version,updatedAt,widgetCount}`) ordenado por `updatedAt` desc y luego `name` asc; (h) las lecturas devuelven **copias** (mutar el resultado no afecta al store); (i) `Mutex`: una tarea que rechaza no rompe la cola (la siguiente corre).
- **GREEN**:
  ```ts
  import { randomBytes } from "node:crypto";
  import { LIMITS, type Board, type BoardInput, type BoardSummary, type BoardsFile, type WidgetConfig } from "./boardSchema.js";

  export type UpdateResult = { status: "ok"; board: Board } | { status: "not_found" } | { status: "conflict"; board: Board };
  export interface BoardStore {
    list(): Promise<BoardSummary[]>;                 // updatedAt desc, luego name asc
    get(id: string): Promise<Board | null>;
    create(input: BoardInput): Promise<Board>;       // version 1; lanza Error("limit:boards") si ya hay 100
    update(id: string, input: BoardInput, baseVersion: number): Promise<UpdateResult>;
    remove(id: string): Promise<boolean>;
  }
  export type StoreOpts = { now?: () => number; newId?: () => string };
  const hex8 = () => randomBytes(4).toString("hex");

  /** Cola de promesas: serializa las mutaciones; un fallo NO rompe la cola. */
  export class Mutex {
    private tail: Promise<unknown> = Promise.resolve();
    run<T>(fn: () => Promise<T>): Promise<T> {
      const result = this.tail.then(fn);
      this.tail = result.catch(() => undefined);
      return result;
    }
  }

  /** Lógica de negocio sobre un estado + una función `persist`. Cada mutación trabaja sobre una COPIA y solo se adopta si persist() tuvo éxito. */
  export function makeStore(initial: BoardsFile, persist: (next: BoardsFile) => Promise<void>, opts: StoreOpts = {}): BoardStore {
    const now = opts.now ?? Date.now;
    const newId = opts.newId ?? (() => `b_${hex8()}`);
    let state: BoardsFile = structuredClone(initial);
    const mutex = new Mutex();
    const commit = async (next: BoardsFile) => { await persist(structuredClone(next)); state = next; };
    const withIds = (widgets: BoardInput["widgets"]): WidgetConfig[] => {
      const used = new Set(widgets.flatMap((w) => (w.id ? [w.id] : [])));
      return widgets.map((w) => {
        if (w.id) return w as WidgetConfig;
        let id = ""; do { id = `w_${hex8()}`; } while (used.has(id));
        used.add(id);
        return { ...w, id };
      });
    };
    return {
      async list() {
        return state.boards.map((b) => ({ id: b.id, name: b.name, version: b.version, updatedAt: b.updatedAt, widgetCount: b.widgets.length }))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name));
      },
      async get(id) { const b = state.boards.find((x) => x.id === id); return b ? structuredClone(b) : null; },
      create: (input) => mutex.run(async () => {
        if (state.boards.length >= LIMITS.maxBoards) throw new Error("limit:boards");
        const at = new Date(now()).toISOString();
        const board: Board = { id: newId(), name: input.name, version: 1, createdAt: at, updatedAt: at, widgets: withIds(input.widgets) };
        await commit({ ...state, boards: [...state.boards, board] });
        return structuredClone(board);
      }),
      update: (id, input, baseVersion) => mutex.run(async (): Promise<UpdateResult> => {
        const prev = state.boards.find((b) => b.id === id);
        if (!prev) return { status: "not_found" };
        if (prev.version !== baseVersion) return { status: "conflict", board: structuredClone(prev) };
        const board: Board = { ...prev, name: input.name, widgets: withIds(input.widgets), version: prev.version + 1, updatedAt: new Date(now()).toISOString() };
        await commit({ ...state, boards: state.boards.map((b) => (b.id === id ? board : b)) });
        return { status: "ok", board: structuredClone(board) };
      }),
      remove: (id) => mutex.run(async () => {
        if (!state.boards.some((b) => b.id === id)) return false;
        await commit({ ...state, boards: state.boards.filter((b) => b.id !== id) });
        return true;
      }),
    };
  }
  export const createMemoryBoardStore = (opts: StoreOpts = {}): BoardStore => makeStore({ schemaVersion: 1, boards: [] }, async () => undefined, opts);
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: las lecturas (`list/get`) leen `state` confirmado **sin** pasar por el mutex (BRD-05); `commit` clona antes de persistir; `updatedAt` desc con strings ISO (orden lexicográfico = cronológico).
- **Commit**: `feat(server): BoardStore en memoria con mutex y control de versión`

#### [x] L4-02 — `openFileBoardStore`: apertura con archivo ausente/corrupto/inválido (BRD-04)
- **Repo/rama**: DASH · **Cubre**: BRD-04, R-25. **Depende de**: L4-01
- **Archivos**: modificar `boardStore.ts`, `boardStore.test.ts`.
- **RED** (dir temporal): (a) archivo ausente → `list()` = `[]` y **no existe** `boards.json`; (b) JSON truncado `{ "schemaVersion": 1, "boards": [ ` → `list()` `[]`, existe `boards.corrupt-<epochMs>.json` con el contenido original, y `log` fue llamado **exactamente una vez** con la línea `[boards] boards.json inválido; movido a boards.corrupt-<ts>.json y se arranca vacío` (con el `<ts>` real; **sin** el texto `"schemaVersion"` ni contenido del archivo); (c) JSON válido pero esquema inválido (`{"schemaVersion":1,"boards":[{"id":"x"}]}`) → aparta y arranca vacío; (d) `{"schemaVersion":2,"boards":[]}` → aparta y arranca vacío; (e) un `boards.json` válido previo → `list()` lo muestra; (f) si el `rename` de apartado falla con `EIO` → `openFileBoardStore` **rechaza** (no arranca pisando); (g) `dir` inexistente en la apertura → vacío sin error.
- **GREEN** (agregar a `boardStore.ts`; `persistFile` se implementa en L4-03: por ahora un `async () => undefined`):
  ```ts
  import * as fsp from "node:fs/promises";
  import { join } from "node:path";
  import { boardsFileSchema } from "./boardSchema.js";

  export type FsOps = {
    readFile(p: string, enc: "utf8"): Promise<string>;
    writeFile(p: string, data: string, enc: "utf8"): Promise<void>;
    rename(from: string, to: string): Promise<void>;
    copyFile(from: string, to: string): Promise<void>;
    rm(p: string, o?: { force?: boolean }): Promise<void>;
    mkdir(p: string, o: { recursive: true }): Promise<unknown>;
  };
  const defaultFs: FsOps = { readFile: (p, e) => fsp.readFile(p, e), writeFile: (p, d, e) => fsp.writeFile(p, d, e), rename: (a, b) => fsp.rename(a, b),
    copyFile: (a, b) => fsp.copyFile(a, b), rm: (p, o) => fsp.rm(p, o), mkdir: (p, o) => fsp.mkdir(p, o) };
  const RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
  export async function withRetry<T>(fn: () => Promise<T>, sleep: (ms: number) => Promise<void>, attempts = 5, baseMs = 20): Promise<T> {
    for (let i = 0; ; i++) {
      try { return await fn(); }
      catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? "";
        if (i >= attempts - 1 || !RETRY_CODES.has(code)) throw err;
        await sleep(baseMs * 2 ** i);          // 20, 40, 80, 160
      }
    }
  }
  export type FileStoreOpts = { dir: string; now?: () => number; fs?: Partial<FsOps>; sleep?: (ms: number) => Promise<void>; log?: (msg: string) => void };

  export async function openFileBoardStore(opts: FileStoreOpts): Promise<BoardStore> {
    const fs: FsOps = { ...defaultFs, ...opts.fs };
    const now = opts.now ?? Date.now;
    const log = opts.log ?? ((m: string) => console.warn(m));
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const target = join(opts.dir, "boards.json");
    let initial: BoardsFile = { schemaVersion: 1, boards: [] };
    let raw: string | null = null;
    try { raw = await fs.readFile(target, "utf8"); }
    catch (err) { if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err; }
    if (raw !== null) {
      let valid = false;
      try { const p = boardsFileSchema.safeParse(JSON.parse(raw)); if (p.success) { initial = p.data; valid = true; } } catch { /* JSON inválido */ }
      if (!valid) {
        const name = `boards.corrupt-${now()}.json`;
        await withRetry(() => fs.rename(target, join(opts.dir, name)), sleep);    // si falla, rechaza: no se arranca pisando
        log(`[boards] boards.json inválido; movido a ${name} y se arranca vacío`);
      }
    }
    return makeStore(initial, async () => undefined /* L4-03 */, { now });
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: nunca loguear contenido del archivo ni issues de zod; **no** se restaura el `.bak` automáticamente.
- **Commit**: `feat(server): openFileBoardStore con arranque seguro ante archivo corrupto`

#### [x] L4-03 — Escritura atómica: tmp → `.bak` → rename (BRD-03)
- **Repo/rama**: DASH · **Cubre**: BRD-03. **Depende de**: L4-02
- **Archivos**: modificar `boardStore.ts`, `boardStore.test.ts`.
- **RED** (dir temporal real): (a) escritura exitosa: con un `boards.json` previo válido, `create(...)` → `boards.json` parsea con `boardsFileSchema`, existe `boards.json.bak` con el contenido **anterior** y no queda ningún `*.tmp-*` (`readdir`); la primera escritura (sin archivo previo) no genera `.bak`; (b) **fallo entre tmp y rename**: `fs.rename` inyectado que lanza `Object.assign(new Error("boom"),{code:"EIO"})` → `create` rechaza, `boards.json` conserva su contenido anterior **byte a byte**, `list()` **no** incluye el board nuevo y no queda tmp; (c) persiste entre reinicios: crear un board, abrir **otro** `openFileBoardStore` sobre el mismo `dir` → `list()` lo muestra con su `version`; (d) directorio inexistente (`dir/sub/deep`): `create` crea el directorio recursivamente y escribe; (e) el JSON se escribe con indentación de 2 espacios; (f) el estado en memoria no avanza si falla el disco (ya cubierto por (b)).
- **GREEN** — reemplazar el `persist` placeholder:
  ```ts
  const persist = async (next: BoardsFile): Promise<void> => {
    await fs.mkdir(opts.dir, { recursive: true });
    const text = JSON.stringify(next, null, 2);
    const tmp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
    try {
      await fs.writeFile(tmp, text, "utf8");
      await withRetry(() => fs.copyFile(target, `${target}.bak`).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; }), sleep);
      await withRetry(() => fs.rename(tmp, target), sleep);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;                                     // el original queda intacto; el estado en memoria no cambia
    }
  };
  return makeStore(initial, persist, { now });
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: orden exacto de la spec: mkdir → serializar el estado **nuevo** → `writeFile(tmp)` → copiar actual a `.bak` → `rename` con reintentos → recién ahí `state = next` (lo hace `commit`). En Windows el `rename` sobre un archivo existente funciona pero puede dar `EPERM`/`EBUSY` por antivirus (L4-04).
- **Commit**: `feat(server): escritura atómica de boards.json con backup`

#### [x] L4-04 — Reintentos Windows, cola tras fallo y concurrencia (BRD-03/BRD-05)
- **Repo/rama**: DASH · **Cubre**: BRD-03 (reintentos), BRD-05. **Depende de**: L4-03
- **Archivos**: modificar `boardStore.test.ts` (y `boardStore.ts` si algo falla).
- **RED/GREEN**: (a) `rename` que falla 2 veces con `code:"EPERM"` y luego funciona → `create` resuelve OK, `rename` llamado **3** veces y `sleep` recibió **`[20, 40]`**; (b) `rename` que siempre falla con `EBUSY` → `update(...)` rechaza tras **5 intentos** (`sleep` `[20,40,80,160]`) y el estado en memoria queda sin cambios; (c) un error no reintentable (`EIO`) se intenta **1** vez; (d) la cola sobrevive: `rename` falla solo la primera vez → `create(A)` rechaza y `create(B)` resuelve, `list()` contiene solo B; (e) `Promise.all([update(id,A,1), update(id,B,1)])` → exactamente una `ok` (versión 2) y la otra `conflict`; el archivo final tiene la versión 2 con el contenido del ganador; (f) las lecturas no esperan: con un `rename` que tarda (promesa pendiente) una mutación está en curso y `list()` resuelve **ya** con el estado anterior.
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `test(server): reintentos, cola y concurrencia del BoardStore`

#### [x] L4-05 — `dataDir` en config, `.gitignore` y `env.example` (BRD-07, 1.ª parte)
- **Repo/rama**: DASH · **Cubre**: BRD-07. **Depende de**: L4-04
- **Archivos**: modificar `server/src/config.ts`, `server/src/config.test.ts`, `.gitignore`, `env.example` (**leerlos antes; NO leer ni tocar `.env`**); crear `server/src/gitignore.test.ts`.
- **RED**: (a) `loadConfig({MCP_HTTP_KEY:"k",HELMCODE_API_KEY:"h",DASHBOARD_TOKEN:"x".repeat(16)}).dataDir === "./data"`; (b) `DASHBOARD_DATA_DIR:"  /var/lib/dash  "` → `"/var/lib/dash"`; (c) `gitignore.test.ts`: lee `../../.gitignore` (`new URL("../../.gitignore", import.meta.url)`) y verifica una línea **exacta** `data/`.
- **GREEN**: `DashboardConfig` suma `dataDir: string`; en `loadConfig` agregar `dataDir: env.DASHBOARD_DATA_DIR?.trim() || "./data"` (sin resolver rutas: `loadConfig` sigue pura; no agregar a `REQUIRED`); `.gitignore` agregar la línea `data/`; `env.example` agregar (comentado): `# Carpeta de tableros compartidos (boards.json). En producción: volumen persistente.` y `# DASHBOARD_DATA_DIR=./data`.
- **Aceptación**: verde; los tests existentes de `loadConfig` siguen pasando. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(server): dataDir configurable para tableros`

#### [x] L4-06 — Rutas `/api/boards` (1/2): 503, GET lista, POST, 413 y validación de tools (BRD-06)
- **Repo/rama**: DASH · **Cubre**: BRD-06 (parte), BRD-08, R-24. **Depende de**: L4-05
- **Archivos**: modificar `server/src/app.ts`; crear `server/src/boardsRoutes.test.ts` (leer `app.test.ts` antes: reutilizar `setup()`/gateway falso/`TOKEN`/helper de requests; `ToolService` real con gateway falso).
- **RED** (`createApp({..., boards: createMemoryBoardStore()})`): (a) sin header `authorization` → 401 `{error:"unauthorized"}` en `GET /api/boards`, `POST /api/boards`, `GET|PUT|DELETE /api/boards/:id` (las 5); (b) crear con el ejemplo completo de BRD-01 → **201**, `board.version===1`, `board.widgets[0].id` matchea `^w_[0-9a-f]{8}$`; (c) `{"name":"","widgets":[]}` → 400 `invalid_body` con `message` que **empieza** con `"name:"`; (d) body `{not json` → 400 `invalid_body`; (e) tool con `readOnly:false` en el catálogo falso (`handoff__handoffs_create`) → 400 `{error:"invalid_body",message:"La tool handoff__handoffs_create no es de solo lectura"}`; (f) tool desconocida (`obs__nueva`) o catálogo caído (`gateway.listTools` rechaza) → **201** (se acepta); (g) body de 300 000 bytes → 413 `{error:"payload_too_large"}`; (h) 100 tableros creados y un 101.º → 409 `{error:"limit_reached",message:"Máximo 100 tableros"}`; (i) `GET /api/boards` → 200 `{boards: BoardSummary[]}`; (j) `createApp` **sin** `boards` → `GET /api/boards` con token → 503 `{error:"boards_unavailable"}`, y los tests existentes de `app.test.ts` (que no pasan `boards`) siguen verdes; (k) store que rechaza con `Error("EIO /ruta/secreta")` → 500 `{error:"storage_error",message:"No se pudo guardar el tablero"}` y el body **no** contiene `"/ruta/secreta"`; (l) `args:{q:"x".repeat(5000)}` → 400 `invalid_body` y `message` contiene `args`.
- **GREEN** (en `app.ts`; imports: `boardInputSchema`, `LIMITS`, `BoardInput` de `./boardSchema.js`; `type BoardStore` de `./boardStore.js`):
  ```ts
  type AppDeps = { /* …lo existente… */ boards?: BoardStore };
  // dentro de createApp, DESPUÉS del middleware de auth (heredan Bearer):
  const firstIssue = (e: z.ZodError) => { const i = e.issues[0]; return i ? `${i.path.join(".") || "(raíz)"}: ${i.message}` : "cuerpo inválido"; };
  const storeError = (c: Context, err: unknown) => {
    console.error("[boards] error de almacenamiento:", err instanceof Error ? err.message : String(err));   // solo al log del servidor
    return c.json({ error: "storage_error", message: "No se pudo guardar el tablero" }, 500);
  };
  const unavailable = (c: Context) => c.json({ error: "boards_unavailable" }, 503);
  async function readJson(c: Context): Promise<{ ok: true; json: unknown } | { ok: false; res: Response }> {
    const text = await c.req.text();
    if (Buffer.byteLength(text, "utf8") > LIMITS.maxBodyBytes) return { ok: false, res: c.json({ error: "payload_too_large" }, 413) };
    try { return { ok: true, json: JSON.parse(text) }; }
    catch { return { ok: false, res: c.json({ error: "invalid_body", message: "JSON inválido" }, 400) }; }
  }
  /** Tool de escritura → nombre; desconocida o catálogo caído → se acepta (el widget queda "obsoleto" en el front). */
  const writeToolIn = async (input: BoardInput): Promise<string | null> => {
    for (const w of input.widgets) for (const s of w.sources) {
      try { const info = await deps.tools.find(s.tool); if (info && info.readOnly === false) return s.tool; } catch { /* catálogo caído */ }
    }
    return null;
  };
  app.get("/api/boards", async (c) => {
    if (!deps.boards) return unavailable(c);
    try { return c.json({ boards: await deps.boards.list() }); } catch (err) { return storeError(c, err); }
  });
  app.post("/api/boards", async (c) => {
    if (!deps.boards) return unavailable(c);
    const body = await readJson(c);
    if (!body.ok) return body.res;
    const parsed = boardInputSchema.safeParse(body.json);
    if (!parsed.success) return c.json({ error: "invalid_body", message: firstIssue(parsed.error) }, 400);
    const bad = await writeToolIn(parsed.data);
    if (bad) return c.json({ error: "invalid_body", message: `La tool ${bad} no es de solo lectura` }, 400);
    try { return c.json({ board: await deps.boards.create(parsed.data) }, 201); }
    catch (err) {
      if (err instanceof Error && err.message === "limit:boards") return c.json({ error: "limit_reached", message: "Máximo 100 tableros" }, 409);
      return storeError(c, err);
    }
  });
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: las rutas van **después** de `app.use("/api/*", …)` (heredan auth: 401 antes que 503); se lee `await c.req.text()` y se mide **antes** de `JSON.parse`; `AppDeps.boards` es **opcional**; `Response` es el global de DOM/undici (disponible por `lib: DOM`).
- **Commit**: `feat(server): rutas GET/POST /api/boards con límites y validación de tools`

#### [x] L4-07 — Rutas `/api/boards/:id` (2/2): GET, PUT con 409, DELETE (BRD-06)
- **Repo/rama**: DASH · **Cubre**: BRD-06. **Depende de**: L4-06
- **Archivos**: modificar `server/src/app.ts`, `server/src/boardsRoutes.test.ts`.
- **RED**: (a) `GET /api/boards/b_deadbeef` inexistente → 404 `{error:"board_not_found"}`; existente → 200 `{board}`; (b) `PUT` con body **plano** `{name,widgets,baseVersion}`: `baseVersion` igual a la actual → 200 con `board.version` +1; (c) tablero en `version 3` y `PUT baseVersion:2` → 409 `{error:"version_conflict", board}` con `board.version===3`, y un `GET` posterior lo devuelve sin cambios; (d) `PUT` a id inexistente → 404 `board_not_found`; (e) `baseVersion` ausente/`0`/`"1"` → 400 `invalid_body` con `message` que empieza `baseVersion:`; body inválido → 400 con `"<path>: …"`; body >262144 bytes → 413; tool de escritura → 400; (f) `DELETE /api/boards/:id` → 200 `{deleted:true}` y luego `GET` → 404; `DELETE` inexistente → 404 `board_not_found`; **sin** `?version` (R-24); (g) store que lanza → 500 `storage_error` en PUT y DELETE.
- **GREEN**:
  ```ts
  app.get("/api/boards/:id", async (c) => {
    if (!deps.boards) return unavailable(c);
    try { const board = await deps.boards.get(c.req.param("id")); return board ? c.json({ board }) : c.json({ error: "board_not_found" }, 404); }
    catch (err) { return storeError(c, err); }
  });
  app.put("/api/boards/:id", async (c) => {
    if (!deps.boards) return unavailable(c);
    const body = await readJson(c);
    if (!body.ok) return body.res;
    if (typeof body.json !== "object" || body.json === null || Array.isArray(body.json)) return c.json({ error: "invalid_body", message: "(raíz): se esperaba un objeto" }, 400);
    const { baseVersion, ...rest } = body.json as Record<string, unknown>;
    if (!Number.isInteger(baseVersion) || (baseVersion as number) < 1) return c.json({ error: "invalid_body", message: "baseVersion: debe ser un entero ≥ 1" }, 400);
    const parsed = boardInputSchema.safeParse(rest);
    if (!parsed.success) return c.json({ error: "invalid_body", message: firstIssue(parsed.error) }, 400);
    const bad = await writeToolIn(parsed.data);
    if (bad) return c.json({ error: "invalid_body", message: `La tool ${bad} no es de solo lectura` }, 400);
    try {
      const r = await deps.boards.update(c.req.param("id"), parsed.data, baseVersion as number);
      if (r.status === "not_found") return c.json({ error: "board_not_found" }, 404);
      if (r.status === "conflict") return c.json({ error: "version_conflict", board: r.board }, 409);
      return c.json({ board: r.board });
    } catch (err) { return storeError(c, err); }
  });
  app.delete("/api/boards/:id", async (c) => {
    if (!deps.boards) return unavailable(c);
    try { return (await deps.boards.remove(c.req.param("id"))) ? c.json({ deleted: true }) : c.json({ error: "board_not_found" }, 404); }
    catch (err) { return storeError(c, err); }
  });
  ```
- **Aceptación**: verde (las 5 rutas con 401/400/404/409/413/500/503 probadas). **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(server): rutas por id de tableros con conflicto de versión`

#### [x] L4-08 — Cablear el store en `index.ts` y documentar (BRD-07, 2.ª parte)
- **Repo/rama**: DASH · **Cubre**: BRD-07. **Depende de**: L4-07
- **Archivos**: modificar `server/src/index.ts`, `README.md` (leerlos antes).
- **Sin test unitario** (cableado): verificación por `npm run typecheck` y revisión.
- **Implementación**:
  ```ts
  import { resolve } from "node:path";
  import { openFileBoardStore } from "./boardStore.js";
  // después de loadConfig y antes de createApp (top-level await; module ESNext lo permite):
  const dataDir = resolve(process.cwd(), config.dataDir);
  const boards = await openFileBoardStore({ dir: dataDir });
  // createApp({ ..., boards });
  // log de arranque: agregar `· tableros en ${dataDir}` (la ruta no es secreta; nunca loguear keys/token).
  ```
  `README.md`: sección "Tableros compartidos": archivo `boards.json` en `DASHBOARD_DATA_DIR` (default `./data`, gitignored), backup `boards.json.bak` (una generación), archivo apartado `boards.corrupt-<epochMs>.json` si el JSON es inválido, **restauración manual** (con el servidor detenido: copiar `boards.json.bak` sobre `boards.json`), y que **en producción debe ser un volumen persistente**; mencionar que son solo configuración (sin datos de clientes).
  **Además (P-2 y P-3, aprobadas por Thomas):** (a) corregir en `README.md` y `env.example` cualquier mención a la rama `feat/mcp-readonly-hint` (usar Grep; el MCP con `readOnlyHint` ya está en `main`; dejar el texto neutro, conservando la advertencia de que `start:http` sirve `dist/` y hay que recompilar el MCP); (b) documentar en `README.md` la caché de lecturas del servidor: TTL 30 s, dedupe de llamadas en vuelo, no se cachea `ok:false`, el chat IA puede ver datos de hasta 30 s de antigüedad.
- **Aceptación**: `npm run typecheck` verde; `npm test` verde; README con los 4 puntos de tableros, la corrección de la mención de la rama (P-2) y la nota de caché (P-3). **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(server): abrir el store de tableros al arrancar y documentar`

#### [x] L4-09 — Caché de lecturas (1/2): TTL, claves y escrituras (TCT-05)
- **Repo/rama**: DASH · **Cubre**: TCT-05, R-21. **Depende de**: L4-08
- **Archivos**: modificar `server/src/toolService.ts`, `server/src/toolService.test.ts` (leer ambos: reutilizar el gateway falso/`now` controlado).
- **RED**: gateway falso que cuenta llamadas y `ToolService` con `now` controlado y catálogo con `obs__metrics_funnel` (`readOnly:true`) y `x__write` (`readOnly:false`): (a) `call("obs__metrics_funnel",{from:"A",to:"B"})` dos veces con 5 s de diferencia → `gateway.callTool` **1** vez y ambas devuelven el mismo `result`; (b) 31 s después → **2** invocaciones; (c) args distintos (`from` distinto) → 2; (d) args con otro **orden de claves** (`{b:1,a:2}` vs `{a:2,b:1}`) → misma clave → 1; (e) escritura (`readOnly:false`) llamada dos veces → ambas `status:"approval_required"` y el gateway **no** se invoca; (f) catálogo `stale` → `approval_required` (comportamiento actual intacto); (g) `claimAndRun` nunca usa caché.
- **GREEN** (código completo; `hashArgs` ya canonicaliza → equivale a `stableStringify`):
  ```ts
  import { hashArgs, toPublic, type ApprovalStore, type Args, type PendingApproval, type PublicApproval } from "./approvals.js";
  type Deps<C> = { gateway: McpGateway; approvals: ApprovalStore<C>; now?: () => number; catalogTtlMs?: number;
    /** TTL de la caché de lecturas idénticas. 0 la desactiva (el dedupe en vuelo SIGUE activo). Default 30 s. */
    readCacheTtlMs?: number; readCacheMax?: number /* default 200 */ };
  type ReadEntry = { promise: Promise<ToolResult>; settledAt: number | null };
  // en la clase: private reads = new Map<string, ReadEntry>();
  // call(): reemplazar la línea final por  return { status: "ok", result: await this.cachedRead(name, args) };

  /** Dedupe en vuelo + TTL corto. Nunca cachea ok:false. Afecta también al chat IA (30 s): aceptado, documentarlo. */
  private cachedRead(name: string, args: Args): Promise<ToolResult> {
    const ttl = this.deps.readCacheTtlMs ?? 30_000;
    const max = this.deps.readCacheMax ?? 200;
    const key = `${name}:${hashArgs(args)}`;
    const hit = this.reads.get(key);
    if (hit) {
      const fresh = hit.settledAt === null || (ttl > 0 && this.now() - hit.settledAt < ttl);   // en vuelo o dentro del TTL
      if (fresh) return hit.promise;
      this.reads.delete(key);
    }
    const entry: ReadEntry = { promise: undefined as unknown as Promise<ToolResult>, settledAt: null };
    entry.promise = this.deps.gateway.callTool(name, args).then(
      (r) => { if (r.ok && ttl > 0) entry.settledAt = this.now(); else if (this.reads.get(key) === entry) this.reads.delete(key); return r; },
      (err) => { if (this.reads.get(key) === entry) this.reads.delete(key); throw err; },
    );
    this.reads.set(key, entry);
    while (this.reads.size > max) this.reads.delete(this.reads.keys().next().value as string);
    return entry.promise;
  }
  ```
- **Aceptación**: verde; los tests viejos de `toolService.test.ts` intactos. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: el TTL se mide desde que la promesa **resuelve** (`settledAt`); `claimAndRun`/`requestApproval` no se tocan.
- **Commit**: `feat(server): caché de lecturas idénticas en ToolService`

#### [x] L4-10 — Caché de lecturas (2/2): dedupe en vuelo, errores, TTL 0 y tope (TCT-05)
- **Repo/rama**: DASH · **Cubre**: TCT-05. **Depende de**: L4-09
- **Archivos**: modificar `toolService.test.ts` (y `toolService.ts` si algo falla).
- **RED/GREEN**: (a) **dedupe de vuelo**: dos `call()` simultáneas con `Promise.all` (gateway con promesa manual que resolvés después) → `gateway.callTool` **1** vez; (b) error no se cachea: gateway devuelve `{ok:false,error:"x"}` y luego `{ok:true,data:{}}` → ambas llegan al gateway (2 invocaciones); (c) `readCacheTtlMs:0`: llamadas **secuenciales** idénticas → 2 invocaciones, pero **simultáneas** → 1 (el dedupe no se apaga); (d) `readCacheMax:2` con 3 claves distintas → la más antigua se evicta (volver a pedirla invoca al gateway); (e) un `callTool` que **rechaza** limpia la entrada y propaga el error; (f) entrada evictada mientras estaba en vuelo no borra una entrada nueva con la misma clave (guard `this.reads.get(key) === entry`).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `test(server): dedupe, errores y tope de la caché de lecturas`

### 🛑 PUNTO DE PARADA L4 — checklist de revisión
- [x] Rutas: 401 sin token, 400 `invalid_body` (con `"<path>: …"`), 404 `board_not_found`, 409 `version_conflict`/`limit_reached`, 413 `payload_too_large`, 500 `storage_error` (sin rutas de disco en el body), 503 `boards_unavailable`; **DELETE sin versión**; PUT con body plano.
- [x] Store: escritura atómica (tmp→`.bak`→rename), reintentos `[20,40,80,160]`, corrupto apartado con **una** línea de log sin contenido, mutex, lecturas sin esperar mutex.
- [x] `AppDeps.boards` opcional y los tests viejos de `app.test.ts` intactos y verdes.
- [x] Caché: `hashArgs`, TTL 30 s desde que resuelve, `ok:false` no cacheado, TTL 0 conserva dedupe, tope 200.
- [x] `dataDir`: `loadConfig` puro, `.gitignore` con `data/`, `env.example` y README completos; **no** se leyó ni escribió `.env`.
- [x] `npm test` + `npm run typecheck` verdes.

---

## LOTE L5 — Interfaz del constructor (DASH web, `feat/widget-builder`) · 15 tareas

> Referencias: `specs/widget-builder-ui/spec.md` (WBU-01…WBU-12), `design.md §4.16–§4.19`. **Aplicar R-38, R-45, R-46.** No hay tests de componentes React (sin jsdom): **toda decisión vive en `web/src/lib` con test**; los `.tsx` son finos y se verifican con `npm run typecheck` + la verificación manual de L5-15. **Nunca** `npm run build`. Antes de cada `.tsx`: leer los componentes vecinos (`components/ToolForm.tsx`, `components/WidgetBody.tsx`, `lib/schemaForm.ts`, `views/DataView.tsx`, `App.tsx`) para respetar convenciones.

#### [x] L5-01 — Recharts 2.15.x y `optimizeDeps` (WBU-01)
- **Repo/rama**: DASH · **Cubre**: WBU-01. **Depende de**: L2, L3, L4 aprobados
- **Archivos**: modificar `package.json`, `package-lock.json`, `web/vite.config.ts`; crear `web/src/lib/viteConfig.test.ts`.
- **RED**: `viteConfig.test.ts` lee `web/vite.config.ts` y `package.json` como texto: (a) `optimizeDeps.include` contiene `"recharts"` **y** conserva `"react"`, `"react-dom/client"`, `"react/jsx-dev-runtime"`, `"react-markdown"`, `"remark-gfm"`; (b) `package.json` declara `"recharts": "~2.15.4"` (no 3.x, sin `react-is`).
- **GREEN**: `npm install recharts@~2.15.4` (única instalación permitida; requiere red: si falla → parar y reportar), y en `web/vite.config.ts` agregar `"recharts"` al arreglo `include` (conservar las 5 entradas y el comentario del bug "Outdated Optimize Dep"). **No** agregar dependencias transitivas todavía (solo si Thomas ve el error en L5-15: formato `"recharts > <paquete>"`).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: Recharts 3.x exige `react-is` y cambia la API: **no** instalar `latest`; el cambio en `package-lock.json` es esperado. Si `npm` guardó el rango con otro prefijo (p. ej. `^2.15.4`), corregir a mano `package.json` a `"~2.15.4"` (el test lo exige) sin volver a instalar.
- **Commit**: `feat(web): agregar recharts 2.15 y pre-empaquetarlo en Vite`

#### [x] L5-02 — Paleta `--series-1..8` y clases del constructor (WBU-09)
- **Repo/rama**: DASH · **Cubre**: WBU-09 (estilos), R-45/R-46. **Depende de**: L5-01
- **Archivos**: modificar `web/src/styles.css` (leerlo: reutilizar `--panel --border --muted --warn --accent`, `.btn`, `.card`, `.banner`, `.note`, `.table-wrap`); crear `web/src/lib/stylesPalette.test.ts`.
- **RED**: el test lee `styles.css` y verifica que cada hex de la spec aparece: claro `#2f6fed #e8590c #2f9e44 #ae3ec9 #f08c00 #0c8599 #c2255c #6741d9`, oscuro `#6ea0ff #ff922b #51cf66 #da77f2 #ffd43b #3bc9db #f783ac #9775fa`, y que `--series-1` … `--series-8` están definidas **dos** veces (`:root` y dentro de `@media (prefers-color-scheme: dark)`).
- **GREEN**: agregar (adaptar nombres de variables al CSS existente):
  ```css
  :root { --series-1:#2f6fed; --series-2:#e8590c; --series-3:#2f9e44; --series-4:#ae3ec9; --series-5:#f08c00; --series-6:#0c8599; --series-7:#c2255c; --series-8:#6741d9; }
  @media (prefers-color-scheme: dark) { :root { --series-1:#6ea0ff; --series-2:#ff922b; --series-3:#51cf66; --series-4:#da77f2; --series-5:#ffd43b; --series-6:#3bc9db; --series-7:#f783ac; --series-8:#9775fa; } }
  .subnav { display:inline-flex; gap:4px; margin-bottom:12px; padding:3px; border:1px solid var(--border); border-radius:8px; background:var(--panel); }
  .subnav button { background:none; border:0; padding:5px 12px; border-radius:6px; cursor:pointer; color:var(--muted); }
  .subnav button[aria-selected="true"] { background:var(--accent); color:#fff; }          /* usar la variable de texto sobre acento si ya existe */
  .board-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:12px; }
  .chart-box { width:100%; min-width:280px; height:280px; }
  .chart-warnings { margin:8px 0 0; padding-left:18px; font-size:12px; }
  .chart-warning.warn { color:var(--warn); } .chart-warning.info { color:var(--muted); }
  .widgets .span-2 { grid-column: span 2; }
  @media (max-width: 800px) { .widgets .span-2 { grid-column: auto; } }
  .editor { display:grid; gap:12px; border:1px solid var(--accent); }
  .editor fieldset { border:1px solid var(--border); border-radius:8px; padding:10px; margin:0; }
  .source-card { border:1px dashed var(--border); border-radius:8px; padding:10px; display:grid; gap:8px; }
  .measure-row { display:grid; grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,2fr) auto; gap:6px; align-items:end; }
  @media (max-width: 700px) { .measure-row { grid-template-columns:1fr; } }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): paleta de series y estilos del constructor`

#### [x] L5-03 — `boardsApi` y `callToolForWidget` en `lib/api.ts` (WBU-03)
- **Repo/rama**: DASH · **Cubre**: WBU-03. **Depende de**: L5-02
- **Archivos**: modificar `web/src/lib/api.ts`; crear `web/src/lib/api.test.ts` (stubbear `globalThis.fetch` con `mock.method` de `node:test`; `getToken()` ya tolera la ausencia de `sessionStorage`).
- **RED**: (a) `callToolForWidget("obs__x",{a:1})` con respuesta `200 {status:"ok",result:{ok:true,data:{n:1}}}` → devuelve `result`; la URL llamada es `/api/tools/obs__x/call` con `encodeURIComponent` aplicado (probar con un nombre con caracteres especiales) y body `{args}`; (b) `202 {status:"approval_required",approval:{}}` → `{ok:false,error:"La tool requiere aprobación: no se puede usar en un widget"}`; (c) `404`/`502` (`ApiError`) → `{ok:false,error:<message>}`; (d) `fetch` rechaza → `{ok:false,error:<mensaje>}` **sin lanzar**; (e) `boardsApi.update(id,input,3)` envía `PUT` con body `{...input, baseVersion:3}`; (f) una respuesta 409 `{error:"version_conflict",board:{version:4}}` hace que `boardsApi.update` **lance** `ApiError` con `status===409` y `(body as any).board.version===4`; (g) `boardsApi.remove(id)` hace `DELETE /api/boards/<id>` **sin** query; ids con `encodeURIComponent`.
- **GREEN** (agregar a `api.ts`):
  ```ts
  import type { Board, BoardInput, BoardSummary } from "./boardTypes";
  import type { ToolResult } from "./types";
  export const boardsApi = {
    list: () => api<{ boards: BoardSummary[] }>("/api/boards"),
    get: (id: string) => api<{ board: Board }>(`/api/boards/${encodeURIComponent(id)}`),
    create: (input: BoardInput) => api<{ board: Board }>("/api/boards", { method: "POST", body: input }),
    update: (id: string, input: BoardInput, baseVersion: number) =>
      api<{ board: Board }>(`/api/boards/${encodeURIComponent(id)}`, { method: "PUT", body: { ...input, baseVersion } }),
    remove: (id: string) => api<{ deleted: true }>(`/api/boards/${encodeURIComponent(id)}`, { method: "DELETE" }),
  };
  type CallResponse = { status: "ok"; result: ToolResult } | { status: string };
  export async function callToolForWidget(tool: string, args: Record<string, unknown>): Promise<ToolResult> {
    try {
      const res = await api<CallResponse>(`/api/tools/${encodeURIComponent(tool)}/call`, { method: "POST", body: { args } });
      if (res.status === "ok") return (res as { result: ToolResult }).result;
      if (res.status === "approval_required") return { ok: false, error: "La tool requiere aprobación: no se puede usar en un widget" };
      return { ok: false, error: "La tool no devolvió un resultado de lectura" };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: el `api()` existente trata 2xx (incluido 202) como éxito; `callToolForWidget` **nunca lanza** (el pipeline convierte el error en aviso de fuente).
- **Commit**: `feat(web): cliente de API de tableros y callToolForWidget`

#### [x] L5-04 — `widgetDraft.ts` (1/2): borrador, alias y fuentes (WBU-07)
- **Repo/rama**: DASH · **Cubre**: WBU-07 (parte). **Depende de**: L5-03
- **Archivos**: crear `web/src/lib/widgetDraft.ts`, `widgetDraft.test.ts`.
- **RED**: (a) `emptyWidget()` → `{title:"Nuevo widget",chart:"bar",range:{kind:"relative",days:7},key:{kind:"time",grain:"day"},sources:[],layout:{order:0,span:1}}`; (b) `nextAlias`: fuentes `a`,`b` → `"c"`; con 6 → `null`; con hueco (`a`,`c`) → `"b"`; (c) `addSource(w,{tool,rowSet})` agrega `{alias,tool,args:{},rowSet:rowSet.path,measures:[]}`; con 6 fuentes devuelve **el mismo widget sin cambios** (`assert.equal(addSource(w6,rs), w6)`); (d) `removeSource(w,"b")` la quita sin tocar las demás; (e) `isSaveable`: título `"X"` + 1 fuente con 1 medida → `true`; fuente sin medidas → `false`; título `"  "` → `false`; 0 fuentes → `false`.
- **GREEN**:
  ```ts
  import type { SourceSpec, WidgetInput } from "./boardTypes";
  import type { RowSet } from "./rowSets";
  export function emptyWidget(): WidgetInput {
    return { title: "Nuevo widget", chart: "bar", range: { kind: "relative", days: 7 }, key: { kind: "time", grain: "day" }, sources: [], layout: { order: 0, span: 1 } };
  }
  export function nextAlias(sources: SourceSpec[]): string | null {
    for (const a of "abcdef") if (!sources.some((s) => s.alias === a)) return a;
    return null;
  }
  export function addSource(w: WidgetInput, rs: { tool: string; rowSet: RowSet }): WidgetInput {
    const alias = nextAlias(w.sources);
    if (!alias) return w;
    return { ...w, sources: [...w.sources, { alias, tool: rs.tool, args: {}, rowSet: rs.rowSet.path, measures: [] }] };
  }
  export const removeSource = (w: WidgetInput, alias: string): WidgetInput => ({ ...w, sources: w.sources.filter((s) => s.alias !== alias) });
  export const isSaveable = (w: WidgetInput): boolean => w.title.trim() !== "" && w.sources.length >= 1 && w.sources.every((s) => s.measures.length >= 1);
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): borrador de widget — alias y fuentes`

#### [x] L5-05 — `widgetDraft.ts` (2/2): medidas, llave por defecto y columnas elegibles (WBU-07, Q-01)
- **Repo/rama**: DASH · **Cubre**: WBU-07, R-39/Q-01. **Depende de**: L5-04
- **Archivos**: modificar `widgetDraft.ts`, `widgetDraft.test.ts`.
- **RED**: (a) `setMeasure(source, col)` con `{unit:"pct",additive:false,agg:"avg"}` → `measures[0].agg==="avg"`; con `agg:"sum"` pedido → `"avg"` (no permitido → default); columna aditiva sin `agg` → `"sum"`; alta y **edición** (segunda llamada con la misma columna reemplaza la agregación, no duplica); (b) conteo de filas: `setMeasure(source,{path:"*",…} as Column,"count")` → `measures[0]` = `{path:"*",agg:"count"}`; (c) columna `dimension` con `agg` pedido `"count_distinct"` → ok; sin pedido → primer permitido (`"count"`); (d) `removeMeasure(s,"x")`; (e) `defaultKeyFor`: row set map con `keyColumn.role:"time"`, `grain:"day"` → `{kind:"time",grain:"day"}`; array con columna time sin grano → `grain:"day"`; array con solo `etapa` (dimension) → `{kind:"dimension",by:"etapa"}`; sin time/dimension → `null`; la dimensión por defecto **no es pii**; (f) `keyColumnsFor(rs,"time")` → `[keyColumn(si time), …columnas time]`; `keyColumnsFor(rs,"dimension")` → `[keyColumn(si dimension), …dimension no pii]` (**excluye pii**, Q-01).
- **GREEN**:
  ```ts
  import { allowedAggs, type Column } from "./rowSets";
  import type { AggName, WidgetKey } from "./boardTypes";
  export function setMeasure(s: SourceSpec, col: Column, agg?: AggName): SourceSpec {
    const star = col.path === "*";
    const allowed: AggName[] = star ? ["count"] : allowedAggs(col);
    const wanted: AggName = star ? "count" : (col.agg ?? (col.additive ? "sum" : "avg"));
    const def = allowed.includes(wanted) ? wanted : (allowed[0] ?? "count");
    const chosen = agg && allowed.includes(agg) ? agg : def;
    const i = s.measures.findIndex((m) => m.path === col.path);
    const measures = i >= 0 ? s.measures.map((m, j) => (j === i ? { ...m, agg: chosen } : m)) : [...s.measures, { path: col.path, agg: chosen }];
    return { ...s, measures };
  }
  export const removeMeasure = (s: SourceSpec, path: string): SourceSpec => ({ ...s, measures: s.measures.filter((m) => m.path !== path) });
  export function keyColumnsFor(rs: RowSet, kind: "time" | "dimension"): Column[] {
    const key = rs.keyColumn?.role === kind ? [rs.keyColumn] : [];
    return [...key, ...rs.columns.filter((c) => c.role === kind && (kind === "time" || !c.pii))];
  }
  export function defaultKeyFor(rs: RowSet): WidgetKey | null {
    const t = keyColumnsFor(rs, "time")[0];
    if (t) return { kind: "time", grain: t.grain ?? "day" };
    const d = keyColumnsFor(rs, "dimension")[0];
    return d ? { kind: "dimension", by: d.name } : null;
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): borrador de widget — medidas, llave y columnas elegibles`

#### [x] L5-06 — Utilidades puras de tablero: `boardLayout` y `RunRegistry` (WBU-08/WBU-11)
- **Repo/rama**: DASH · **Cubre**: WBU-11, WBU-08 (anti-carrera). **Depende de**: L5-05
- **Archivos**: crear `web/src/lib/boardLayout.ts`, `boardLayout.test.ts`, `web/src/lib/runRegistry.ts`, `runRegistry.test.ts`.
- **RED**: `boardLayout`: (a) `sortedWidgets` ordena por `layout.order` asc (estable, empate por posición); (b) escenario "subir un widget": órdenes `0,1,2`, `moveWidget(ws, idDelOrden2, "up")` → el movido pasa a `order 1` y el vecino a `2` (intercambio), el resto intacto; subir el primero / bajar el último → sin cambios (mismo arreglo); (c) `nextOrder(ws)` = máx+1 (o 0 si vacío); (d) `cardClass(w)` → `"card widget span-2"` si `span===2`, `"card widget"` si no; `RunRegistry`: (e) `start(id)` devuelve ids crecientes por widget; `isCurrent(id,n)` solo para el último → simula "respuesta vieja descartada" (iniciar 1, iniciar 2, resolver 2 y luego 1: `isCurrent(id,1)===false`).
- **GREEN**:
  ```ts
  // boardLayout.ts
  import type { WidgetConfig, WidgetInput } from "./boardTypes";
  type W = Pick<WidgetInput, "layout"> & { id?: string };
  export const sortedWidgets = <T extends W>(ws: T[]): T[] => ws.map((w, i) => ({ w, i })).sort((a, b) => a.w.layout.order - b.w.layout.order || a.i - b.i).map((x) => x.w);
  export function moveWidget<T extends W>(ws: T[], id: string, dir: "up" | "down"): T[] {
    const s = sortedWidgets(ws);
    const i = s.findIndex((w) => w.id === id);
    const j = dir === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= s.length) return ws;
    const a = s[i], b = s[j];
    return ws.map((w) => (w === a ? { ...w, layout: { ...w.layout, order: b.layout.order } } : w === b ? { ...w, layout: { ...w.layout, order: a.layout.order } } : w));
  }
  export const nextOrder = (ws: W[]): number => (ws.length ? Math.max(...ws.map((w) => w.layout.order)) + 1 : 0);
  export const cardClass = (w: W): string => (w.layout.span === 2 ? "card widget span-2" : "card widget");
  export type { WidgetConfig };
  // runRegistry.ts
  export class RunRegistry {
    private ids = new Map<string, number>();
    start(id: string): number { const n = (this.ids.get(id) ?? 0) + 1; this.ids.set(id, n); return n; }
    isCurrent(id: string, n: number): boolean { return this.ids.get(id) === n; }
  }
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): orden de widgets y registro anti-carrera`

#### [x] L5-07 — Lógica pura del selector de fuentes y chips de estado (WBU-06, WBU-10)
- **Repo/rama**: DASH · **Cubre**: WBU-06, WBU-10. **Depende de**: L5-06
- **Archivos**: crear `web/src/lib/sourcePicker.ts`, `sourcePicker.test.ts`.
- **RED**: `groupTools(tools, query)`: (a) tool con contrato (`handoffRateSchema`, `readOnly:true`) → disponible, agrupada por `domain`; (b) tool con `x-shape:"opaque"` → `unavailable` con mensaje `"Sin contrato de datos todavía"`; (c) **MCP viejo** (ninguna con `outputSchema`) → todas `unavailable` con `"Esta tool aún no declara contrato"`; (d) **tool nueva aparece sola**: una tool inventada `obs__nueva_metrica` con contrato válido → disponible sin tocar nada; (e) herramientas de escritura nunca disponibles (`"No es de solo lectura"`); (f) `query` filtra por nombre/descripción (case-insensitive) en ambas listas; (g) orden estable por dominio y nombre; (h) `sourceChip(state)`: `failed`→`"falló"`, `stub`→`"todavía no implementada"`, `empty`/`not_found`→`"sin filas"`, `data_error`→`"devolvió un error"`, `obsolete`→`"obsoleta"`, `ok`→`null`.
- **GREEN**:
  ```ts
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
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`.
- **Gotchas**: **no** hay lista hardcodeada de tools: todo sale de `contractState`.
- **Commit**: `feat(web): agrupación de fuentes por contrato y chips de estado`

#### [x] L5-08 — `ChartView.tsx` (WBU-09)
- **Repo/rama**: DASH · **Cubre**: WBU-09, R-38/R-45. **Depende de**: L5-07
- **Archivos**: crear `web/src/components/ChartView.tsx` (`export default`).
- **Sin test** (componente). **Implementación** (base `design.md §4.17` **adaptada a la spec**): props `{ model: ChartModel }` (sin `active`); colores `var(--series-N)` con `N = (index % 8) + 1` (**no** hook de paleta, R-45); contenedor `.chart-box` (min-width 280, alto 280) con `<ResponsiveContainer width="100%" height="100%" minWidth={280}>`; `isAnimationActive={false}`.
  - `cartesian`+`line`: `<LineChart data={model.data}>`, `<XAxis dataKey="x">`, un `<Line dataKey={s.key} name={s.label} stroke={`var(--series-N)`} connectNulls={false} yAxisId={s.axis}>` por serie (**huecos sin línea**; usar `dot={{ r: 2 }}` para que un punto aislado se vea); `bar`: `<BarChart>` con `<Bar fill=… yAxisId=…>`; `<YAxis yAxisId="left">` siempre y, si alguna serie tiene `axis:"right"`, `<YAxis yAxisId="right" orientation="right">`; ticks y `<Tooltip formatter>` con `formatByUnit(valor, unidad de la serie)` (unidad por `item.dataKey` → `model.series`); `<Legend />`; `dataKey` **sin puntos** (ya son `seriesKey`).
  - `pie`: `<PieChart><Pie data={model.data} dataKey="value" nameKey="name">` con `<Cell fill=var(--series-N)>` y tooltip/leyenda con `formatByUnit(value, model.unit)`.
  - `table`: `<div className="table-wrap"><table className="data">` con `columns`/`rows`, celdas `formatByUnit` (`null` → `"—"`); si `truncated` → `<p className="note">Se muestran las primeras 500 filas.</p>`.
  - `empty`: `<p className="note">Sin datos para mostrar.</p>` (`no_rows`) o `Elegí al menos una medida.` (`no_series`).
  - Debajo de todo: `<ul className="chart-warnings">` con `<li className={`chart-warning ${w.severity}`}>{w.message}</li>`, los `warn` primero.
- **Tipado**: si el `formatter` de Recharts 2.15 no calza, tiparlo con el tipo `Formatter` exportado por la librería o castear el callback; **no usar `any`**.
- **Aceptación**: `npm run typecheck` verde; `npm test` verde.
- **Gotchas**: el componente **no** decide si montarse; el padre no lo renderiza con la vista oculta (evita `ResponsiveContainer` 0×0); se carga con `React.lazy`.
- **Commit**: `feat(web): ChartView con Recharts (barras, líneas, torta, tabla)`

#### [x] L5-09 — `SourcePicker.tsx` y `SourceEditor.tsx` (WBU-06, WBU-07)
- **Repo/rama**: DASH · **Cubre**: WBU-06, WBU-07 (UI de fuente). **Depende de**: L5-08
- **Archivos**: crear `web/src/components/SourcePicker.tsx`, `web/src/components/SourceEditor.tsx` (leer `lib/schemaForm.ts` y `components/ToolForm.tsx` para `fieldsFromSchema`/render de campos y reutilizarlos).
- **Sin test** (componentes finos). **SourcePicker** `{ catalog: Catalog; value: string; onPick(tool: string): void }`: campo de búsqueda + `<select>` con `<optgroup label={domain}>` de `groupTools(catalog.tools, query).available`; debajo `<details><summary>No disponibles (N)</summary>` con cada tool deshabilitada + `message`; si `catalog.stale` → `<p className="note">Catálogo desactualizado: el MCP no respondió.</p>`.
- **SourceEditor** `{ widget; source; catalog; onChange(source); onRemove() }`: (1) `SourcePicker`; al cambiar la tool → `extractRowSets(info.outputSchema)`, `rowSet` = primer `path`, `args = {}`, `measures = []`, `keyPath` y `unpivot` limpiados; (2) `<select>` de row set (`label`); (3) llave: `<select keyPath>` con `keyColumnsFor(rs, widget.key.kind)` (**sin pii**) — opción vacía = resolución automática; (4) si `rs.kind==="record"`: checkbox "Despivotar medidas (una barra por medida)" → `unpivot`; (5) medidas: lista con `<select>` de columna (columnas `measure` + "Filas (*)" + dimensiones/time para `count_distinct`, marcando `pii` con "datos personales"), `<select>` de agregación limitado a `allowedAggs`, etiqueta opcional, quitar; botón "Agregar medida"; usar `setMeasure/removeMeasure`; al elegir tool con medidas → `setMeasure` de la 1.ª medida con `agg` por defecto (o `{path:"*",agg:"count"}` si no hay medidas); (6) args: `fieldsFromSchema(info.inputSchema)` **filtrando `from`/`to`**, valores a `source.args`; si `x-requires-one-of`/`required` exigen args mostrar los campos; leyenda fija `El tablero es compartido: no pongas datos de clientes en los parámetros.`; (7) botón "Quitar fuente".
- **Aceptación**: `npm run typecheck` verde; `npm test` verde. **Checkpoint**: ambos.
- **Commit**: `feat(web): selector y editor de fuentes del widget`

#### [x] L5-10 — `WidgetEditor.tsx` (WBU-07)
- **Repo/rama**: DASH · **Cubre**: WBU-07. **Depende de**: L5-09
- **Archivos**: crear `web/src/components/WidgetEditor.tsx`.
- **Sin test**. Props `{ initial: WidgetInput; catalog: Catalog; onSave(w: WidgetInput): void; onCancel(): void; blocked?: boolean }`. Estado `draft`. Secciones (`<fieldset>`): **General** (título, tipo `bar|line|pie|table`, rango 1/7/30 días, ancho `span` 1|2); **Llave del cruce** (`time` + grano `hour|day|week` | `dimension` + `by` elegido entre columnas dimension **no pii** de las fuentes, más `"metrica"` si alguna fuente tiene `unpivot`); **Fuentes** (`SourceEditor` por fuente; "Agregar fuente" `disabled` con `title="Máximo 6 fuentes por widget"` cuando `nextAlias(...)===null`; al agregar la 1.ª fuente aplicar `defaultKeyFor`); **Validación en vivo**: `validateWidget(draft, catalog.tools)` → lista de `error` (bloquean) y `warning` (no bloquean) con su `message`; **Guardar widget** `disabled` si `!ok || !isSaveable(draft) || blocked`; **Cancelar**.
- **Aceptación**: `npm run typecheck` + `npm test` verdes. **Commit**: `feat(web): editor de widgets con validación en vivo`

#### [x] L5-11 — `BoardWidgetCard.tsx` (WBU-08, WBU-10, WBU-11)
- **Repo/rama**: DASH · **Cubre**: WBU-08/10/11 (presentación). **Depende de**: L5-10
- **Archivos**: crear `web/src/components/BoardWidgetCard.tsx` (presentacional; el estado vive en `BoardsView`).
- **Sin test**. Props `{ widget: WidgetConfig; state: { phase: "idle"|"loading"|"ok"|"error"; run?: WidgetRun; at?: Date; message?: string }; obsolete: boolean; onRefresh(); onEdit(); onRemove(); onMove(dir: "up"|"down"); canUp: boolean; canDown: boolean; blocked: boolean }`. `className={cardClass(widget)}`; encabezado con título y botones "Actualizar", "Editar", "↑", "↓", "Quitar" (con `window.confirm("¿Quitar el widget «<título>»?")`); si `obsolete` → `<p className="muted">Este widget quedó obsoleto: la tool o su contrato cambiaron. Editalo o borralo.</p>` (sin gráfico); `loading` → "Cargando…"; `error` → `.widget-error` con el mensaje; `ok` → `const ChartView = lazy(() => import("./ChartView"))` dentro de `<Suspense fallback={<p className="muted">Cargando gráfico…</p>}>` renderizando `run.model`; debajo: **chips** de fuentes con `sourceChip(state)` (`<span className="badge">{alias}: {chip}</span>`) y badge **"muestra parcial"** para `partial`; y `Actualizado hh:mm` (`at.toLocaleTimeString("es-MX",{hour:"2-digit",minute:"2-digit"})`). Ninguna fuente degradada oculta las demás.
- **Aceptación**: `npm run typecheck` + `npm test` verdes. **Commit**: `feat(web): tarjeta de widget con avisos y estados de fuente`

#### [x] L5-12 — `BoardsView.tsx` (1/2): lista, alta, selección, borrado y errores (WBU-04)
- **Repo/rama**: DASH · **Cubre**: WBU-04. **Depende de**: L5-11
- **Archivos**: crear `web/src/components/BoardsView.tsx`.
- **Sin test**. Props `{ catalog: Catalog; active: boolean }`. **Carga perezosa**: `boardsApi.list()` solo la **primera vez** que `active` pasa a `true`. Estados visibles: `"Cargando tableros…"`, `"Todavía no hay tableros. Creá el primero."`, y `.banner.bad` con `err.message` + botón **"Reintentar"** si la lista falla; `ApiError` 401 → mensaje `"Token inválido: volvé a ingresarlo."`. Barra `.board-bar`: `<select>` de tableros (`BoardSummary`), botón "Nuevo tablero" (`disabled` con `title="Máximo 100 tableros"` si `boards.length >= LIMITS.maxBoards`), "Renombrar", "Borrar tablero". Crear: input de nombre `required` `maxLength={80}`; vacío → mensaje `"Poné un nombre (hasta 80 caracteres)."` **sin** llamar a la API; `create({name,widgets:[]})` y seleccionarlo. Seleccionar → `boardsApi.get(id)` y guardar `board` (con `version`). Borrar → `window.confirm("¿Borrar el tablero «<nombre>»? Esta acción no se puede deshacer.")`; si cancela, no llama `remove`. Renombrar → `persist({name, widgets})`: **definir acá** una versión mínima de `persist(input: BoardInput)` (`boardsApi.update(board.id, input, board.version)` → reemplazar `board`; error → `.banner.bad`) para que el checkpoint de esta tarea tipe; L5-13 le agrega el manejo del 409. Importar `LIMITS` de `../lib/boardTypes` (runtime sin zod).
- **Aceptación**: `npm run typecheck` + `npm test` verdes. **Commit**: `feat(web): vista de tableros — lista, alta y borrado`

#### [x] L5-13 — `BoardsView.tsx` (2/2): widgets, ejecución perezosa, conflicto 409 y orden (WBU-05, WBU-08, WBU-11)
- **Repo/rama**: DASH · **Cubre**: WBU-05/08/11. **Depende de**: L5-12
- **Archivos**: modificar `BoardsView.tsx`.
- **Sin test**. Implementar:
  - **Grilla** `<div className="widgets">` con `sortedWidgets(board.widgets).map(w => <BoardWidgetCard …/>)`; botón "Agregar widget" (`disabled` con `title="Máximo 50 widgets por tablero"` si `widgets.length >= LIMITS.maxWidgetsPerBoard`) abre `WidgetEditor` con `{...emptyWidget(), layout:{order: nextOrder(widgets), span:1}}`; "Editar" abre el editor con el widget; guardar → `persist({name, widgets: nuevoArreglo})`.
  - **`persist(input: BoardInput)`** (ampliar la versión mínima de L5-12): `boardsApi.update(board.id, input, board.version)`; éxito → `board` = respuesta; `ApiError` **409** con `body.error==="version_conflict"` → `conflict = { server: body.board, draft: input }`, **no** se descarta el borrador (la grilla renderiza `conflict.draft`), y se muestra `.banner.bad` con el texto exacto `Alguien más modificó este tablero. Se cargó la versión nueva; revisá tus cambios y volvé a guardar.` y dos botones: **"Usar la versión del servidor"** (`board = server`, `conflict = null`) y **"Sobrescribir con mi versión"** (`update(id, draft, server.version)`; si 200 → `board` = respuesta). Mientras hay `conflict`, `blocked` = true: botones de guardado/edición/mover/quitar **deshabilitados**. `ApiError` 404 → recargar lista + banner; otros errores → `.banner.bad`, estado local sin cambios.
  - **Mover**: `moveWidget(widgets, id, dir)` + `persist`.
  - **Ejecución** (`active && board seleccionado`): estado por widget `Record<id, {phase,run?,at?,message?}>` y un `RunRegistry`; `runOne(w)`: `const n = registry.start(w.id)`, `phase:"loading"`, `const run = await runWidget(w, { catalog: catalog.tools, callTool: callToolForWidget })`, y **solo si `registry.isCurrent(w.id, n)`** guardar `ok`; capturar excepción → `error`. `runAll()` = `mapWithLimit(widgets sin obsoletos, 2, runOne)`. Se dispara al activarse la vista, al seleccionar tablero y con "Actualizar todo"; con `active===false` **no** se llama a nada. Widgets con `validateWidget(w, catalog.tools).obsolete` **no se ejecutan** (`obsolete` en la tarjeta). El `ChartView` no se monta con `active===false`.
- **Aceptación**: `npm run typecheck` + `npm test` verdes. **Commit**: `feat(web): tablero con widgets, ejecución acotada y manejo de conflicto 409`

#### [x] L5-14 — Sub-vista en `DataView` y `App` (WBU-02)
- **Repo/rama**: DASH · **Cubre**: WBU-02. **Depende de**: L5-13
- **Archivos**: crear `web/src/lib/dataSub.ts`, `dataSub.test.ts`; modificar `web/src/views/DataView.tsx`, `web/src/App.tsx` (leerlos).
- **RED** (`dataSub.test.ts`): `readSub(storage)` devuelve `"widgets"` por defecto, `"boards"` si el valor guardado es `"boards"`, y `"widgets"` si `getItem` **lanza** (storage no disponible) o devuelve basura; `writeSub(storage,"boards")` no lanza si `setItem` lanza.
- **GREEN**:
  ```ts
  export type Sub = "widgets" | "boards";
  export const SUB_KEY = "anepsa-data-sub";
  export function readSub(storage?: Pick<Storage, "getItem">): Sub {
    try { return storage?.getItem(SUB_KEY) === "boards" ? "boards" : "widgets"; } catch { return "widgets"; }
  }
  export function writeSub(storage: Pick<Storage, "setItem"> | undefined, sub: Sub): void {
    try { storage?.setItem(SUB_KEY, sub); } catch { /* sin storage: no pasa nada */ }
  }
  ```
  `DataView({ catalog, active = true })`: dos sub-pestañas con `role="tablist"` y botones `role="tab"` `aria-selected`: **"Widgets fijos"** (por defecto; el contenido actual **sin cambios**) y **"Mis tableros"** (`<BoardsView catalog={catalog} active={active && sub === "boards"} />`, montado **solo** cuando `sub==="boards"`); el estado inicial `readSub(globalThis.localStorage)` envuelto en `try`; persistir con `writeSub`. En `App.tsx`: `<DataView catalog={catalog} active={tab === "data"} />` (con `tab==="chat"` → `active=false`).
- **Aceptación**: verde; los 14 widgets fijos intactos (`WIDGETS`, `WidgetBody`, `toView` sin tocar). **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(web): sub-vista "Mis tableros" dentro de Datos`

#### [ ] L5-15 — Verificación manual guiada con Thomas (WBU-12)
- **Repo/rama**: DASH · **Cubre**: WBU-12. **Depende de**: L5-14
- **Quién**: **Thomas** (DeepSeek no puede mirar el navegador). DeepSeek: (1) pegar en el reporte los comandos: MCP en la rama (`npm run dev:http` contra el mock `npm run mock`, o producción según decida Thomas) y, en el Dashboard, `npm run dev:server` + `npm run dev:web` (**sin** leer `.env`); (2) pedir a Thomas que recorra el checklist y **esperar su confirmación en el chat**; (3) si Thomas reporta "Outdated Optimize Dep" o pantalla en blanco → agregar la dependencia transitiva a `optimizeDeps.include` con el formato `"recharts > <paquete>"` (cambio mínimo + commit) y volver a pedir verificación; si los colores no se ven → reportar (Q-04: fallback `useSeriesPalette` de `design.md §4.17`, **solo con OK de Thomas**).
- **Checklist (todos deben marcarse OK antes de mergear)**: (a) crear un tablero; (b) widget que cruza **≥3 fuentes por día** y otro **por dimensión** en <2 min; (c) recargar y verlo persistido, y verlo desde **otro navegador** con el mismo token; (d) edición concurrente en dos pestañas → banner 409 con borrador visible y los 2 botones; (e) tools STUB/opacas **no seleccionables** (dentro de "No disponibles", con motivo); (f) una fuente que falla no rompe el resto (aviso visible); (g) sin pantalla en blanco al cambiar de pestañas (Datos ↔ Chat) y el gráfico se ve (sin 0×0); (h) los 14 widgets fijos sin regresión; (i) `npm test` y `npm run typecheck` verdes (**sin build**); (j) modo oscuro del SO → paleta oscura; (k) huecos `null` sin línea/barra (nunca 0); (l) avisos visibles (`partial_sample`, `tz_mismatch`, etc.).
- **Aceptación**: Thomas confirma (a)–(l) en el chat. **No marcar `[x]` sin esa confirmación.**
- **Commit**: solo si hubo ajuste de `optimizeDeps`.

### 🛑 PUNTO DE PARADA L5 — checklist de revisión
- [x] Sin lógica de negocio en `.tsx` (todo en `web/src/lib` con test): `widgetDraft`, `boardLayout`, `runRegistry`, `sourcePicker`, `dataSub`, `api`.
- [x] `ChartView`: `connectNulls={false}`, `dataKey` sin puntos, `var(--series-N)`, eje derecho para la 2.ª unidad, `table` con `"—"`, avisos `.chart-warning.warn|info`.
- [x] `BoardsView`: carga perezosa, `mapWithLimit(…,2,…)`, anti-carrera con `RunRegistry`, 409 con borrador conservado y 2 botones, confirmaciones de borrado con el texto exacto, límites 50/100 con `title`.
- [x] `DataView`: "Widgets fijos" por defecto y sin cambios; `localStorage` envuelto en `try`; `App` pasa `active`.
- [x] `package.json`: `recharts ~2.15.4`; `vite.config.ts`: `"recharts"` en `optimizeDeps.include` con las 5 entradas previas.
- [ ] Thomas confirmó el checklist L5-15; `npm test` + `npm run typecheck` verdes; **no se corrió build**. *(Sin marcar: depende de la validación manual de Thomas, L5-15 (a)–(l). `npm test`/`typecheck` ya están verdes según `verify-report.md` y no se corrió build, pero el ítem exige la confirmación humana.)*

---

## LOTE L6 — Contratos del resto de lecturas (MCP, rama `feat/output-contracts`) · 12 tareas

> Referencias: `specs/mcp-output-contracts/spec.md` (MOC-07, MOC-08, MOC-09, MOC-10), `live-shapes.md` (formas observadas), `design.md §8 (L6)`. Mismo procedimiento por tool que en L1: **fixture sintética (forma de `live-shapes.md`, sin PII) → test rojo → contrato → sacar la tool de `OPAQUE_TOOLS`** (el XOR de exhaustividad falla si queda en ambas). Cada tarea agrega las fixtures a `CONTRACT_FIXTURES`, el contrato a su archivo `src/contracts/<dominio>.ts` (registrar el archivo nuevo en `contracts/index.ts` si no existía) y quita la entrada de `OPAQUE_TOOLS`. Las fixtures entran solas a `mock/fixtures.ts` vía `liveFixtures()` (L1-15) y a los tests genéricos de `contracts.test.ts` (aditivos/edge/anotaciones/row sets en fixture).
> **Regla de formas no observadas (MOC-10)**: una tool cuya forma real de `items` no se vio (listadas en L6-08/L6-09) **no se contrata a ciegas**: o se re-sondea con permiso (L6-01) o queda en `OPAQUE_TOOLS` con motivo **`"forma no observada"`**.

#### [x] L6-01 — Re-sondear tools de forma NO observada (REQUIERE PERMISO EXPLÍCITO DE THOMAS)
- **Repo/rama**: ninguno (solo documentación en `openspec/` del DASH, que está **untracked a propósito**) · **Cubre**: MOC-10 (precondición), decisión 4 de Thomas. **Depende de**: L1 aprobado (se ejecuta al empezar L6, salvo que Thomas pida adelantarlo)
- **Qué**: las siguientes tools devolvieron vacío / `{}` en el sondeo del 2026-10-02 (forma de `items` desconocida): `conversations__intents_misroutes`, `handoff__handoffs_stats`, `handoff__handoffs_sentiment_trend`, `intake__exceptions_list`, `followup__followups_list`, `followup__followups_no_quote_sent`, `faq__faq_unanswered`, `faq__faq_coverage`, `jira__projects_list`, `confluence__spaces_list`. Son **lecturas a n8n de producción** (`https://mcpbot.anepsa.com.mx/mcp`).
- **Pasos**: (1) **Pedir permiso a Thomas en el chat, textual**: "¿Autorizás re-sondear de forma NO observada (solo estructura: claves y tipos, **sin valores**) estas 10 lecturas contra n8n de producción, con un rango de fechas más amplio (p. ej. 90 días) y `limit` 5?". **Esperar respuesta; no continuar sin un sí explícito.** (2) Si hay sí: **DeepSeek no maneja la key ni lee `.env`**: se le pide a Thomas (o a Claude) que ejecute el sondeo y pegue **solo la estructura** (árbol de claves/tipos), nunca valores ni datos personales. (3) Agregar una sección "Re-sondeo <fecha>" al final de `openspec/changes/widget-builder/live-shapes.md` con esas estructuras. (4) **Si no hay permiso** (o una tool sigue vacía): quedan opacas con motivo `"forma no observada"` (se aplica en L6-08).
- **Aceptación**: permiso pedido y respuesta registrada en el reporte; `live-shapes.md` actualizado **o** decisión "sin permiso" anotada. Sin código y **sin commit** (`openspec/` no se versiona: no hacer `git add` de esa carpeta en ningún repo).
- **Registro (2026-10-30)**: Permiso otorgado por Thomas en el chat el 2026-10-30 ('hacé TODO lo que tengas que hacer'); sondeo registrado en `live-shapes-2.md`. (Se sondearon 9 tools: 3 con items reales —`handoffs_stats`, `handoffs_sentiment_trend`, `followups_list`—, 5 vacías y 1 con forma de objeto conocida pero sin items; solo estructura, sin valores. Los 3 contratos observados viven en la rama `feat/contracts-observed` del MCP, sin mergear.)
- **Gotchas**: no escribir valores reales; no llamar a producción desde tests; las tools que **exigen ids de cliente** (notas/tareas/llamadas/correos de contacto, `sessions_get`, etc.) **no** se sondean (requieren dato personal): quedan `"forma no observada"`/REG.

#### [x] L6-02 — Dominio `handoff`: `handoffs_list` y `handoffs_error_rate`
- **Repo/rama**: MCP · **Cubre**: MOC-10, MOC-08 (cursor, PII). **Depende de**: L1 aprobado
- **Archivos**: modificar `contracts/handoff.ts`, `fixtures.ts`, `contracts.test.ts`, `contracts/index.ts` (quitar de `OPAQUE_TOOLS`: `handoff__handoffs_list`, `handoff__handoffs_error_rate`).
- **RED**: fixtures de `live-shapes.md` (`handoffs_list`: 1 item `{tipo:"tarea",id:"t1",cuerpo:"texto sintético",owner_id:"o1",owner_nombre:"Asesor A",creado_en:null}`, `total:1`, `next_cursor:null`, `nota:"…"`; `handoffs_error_rate`: `{total_sesiones:10,sesiones_handoff_error:1,tasa_handoff_error_pct:10,nota:null}`). Tests: escenario spec "lista paginada": `next_cursor` tiene `x-flag:"partial"` y `x-partial-when:"non-null"`; `cuerpo`, `owner_id`, `owner_nombre` `x-pii:true`; `creado_en` `time`; `tipo` `dimension`; row set `items`; error_rate: record `error_rate` con `tasa_handoff_error_pct` `pct` no aditiva.
- **GREEN**:
  ```ts
  handoff__handoffs_list: envelope(obj({
    items: rowsArray("items", "Handoffs", obj({ tipo: dimension(), id: text(), cuerpo: piiText(), owner_id: piiText(), owner_nombre: piiText(), creado_en: time() })),
    total: measure("count"), next_cursor: partialFlag("non-null"), nota: text(),
  })),
  handoff__handoffs_error_rate: envelope(rowsRecord("error_rate", "Tasa de error de handoff", {
    total_sesiones: measure("count"), sesiones_handoff_error: measure("count"), tasa_handoff_error_pct: pctRate(), nota: text() })),
  ```
- **Aceptación**: verde (incl. XOR). **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratos handoffs_list y handoffs_error_rate`

#### [x] L6-03 — Dominio `conversations`: `sessions_list` e `intents_classifications`
- **Repo/rama**: MCP · **Cubre**: MOC-10, MOC-08. **Depende de**: L6-02
- **Archivos**: modificar `contracts/conversations.ts`, `fixtures.ts`, `contracts.test.ts`, `index.ts` (quitar de opacas).
- **RED**: fixtures (`sessions_list`: 2 items como `sessionRow()` con `sla:"SLA_WARNING"` y `"SLA_BREACHED"`, `total_pagina:2`, `next_cursor:"abc"`; `intents_classifications`: items `{session_id,telefono,timestamp,intencion,razon}`, `total`, `nota:null`). Tests (escenario spec): `sessions_list` `data.properties.next_cursor` con `x-flag:"partial"` y `"non-null"`; `total_pagina` `count`; `session_id`/`telefono` `x-pii`; `intents_classifications`: `timestamp` `time`, `intencion` `dimension`, `razon` sin rol, `session_id`/`telefono` pii.
- **GREEN**:
  ```ts
  conversations__sessions_list: envelope(obj({
    items: rowsArray("items", "Sesiones", sessionRow()), total_pagina: measure("count"),
    next_cursor: partialFlag("non-null"), filtros_ignorados: z.unknown().nullish(), nota: text() })),
  conversations__intents_classifications: envelope(obj({
    items: rowsArray("items", "Clasificaciones", obj({ session_id: dimension({ pii: true }), telefono: piiText(), timestamp: time(), intencion: dimension(), razon: text() })),
    total: measure("count"), nota: text() })),
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratos sessions_list e intents_classifications`

#### [x] L6-04 — Dominio `crm`: `tickets_list` y `deals_list` (monto string)
- **Repo/rama**: MCP · **Cubre**: MOC-10 (deals con `measureFromString`), MOC-08. **Depende de**: L6-03
- **Archivos**: modificar `contracts/crm.ts`, `fixtures.ts`, `contracts.test.ts`, `index.ts`.
- **RED**: fixtures de `live-shapes.md` (deals: `amount:"1234.50"` **string**, `closedate`, `createdate`, `deal_currency_code:"MXN"`, `dealstage`, `folio_ot:null`, `owner_nombre:"Asesor A"`, `next_cursor:"c"`; tickets: `hs_ticket_priority:null`, `owner_nombre:null`). Tests: escenario spec "deals con monto string": `items.items.properties.amount` tiene `x-role:"measure"`, `x-unit:"mxn"`, `x-numeric-string:true`; fixture con `amount` string valida y con `amount` number también; `next_cursor` flag; `owner_nombre` `x-pii:true`; `createdate`/`closedate` `time`; `dealstage`/`pipeline` `dimension`.
- **GREEN**:
  ```ts
  crm__tickets_list: envelope(obj({
    items: rowsArray("items", "Tickets", obj({ ticket_id: dimension(), createdate: time(), hs_lastmodifieddate: time(), hs_object_id: dimension(),
      hs_pipeline_stage: dimension(), hs_ticket_priority: dimension(), hubspot_owner_id: dimension(), subject: text(), owner_nombre: piiText() })),
    total: measure("count"), next_cursor: partialFlag("non-null") })),
  crm__deals_list: envelope(obj({
    items: rowsArray("items", "Deals", obj({ deal_id: dimension(), amount: measureFromString("mxn"), closedate: time(), createdate: time(),
      deal_currency_code: dimension(), dealname: text(), dealstage: dimension(), folio_ot: text(), hs_lastmodifieddate: time(), hs_object_id: dimension(),
      hubspot_owner_id: dimension(), pipeline: dimension(), owner_nombre: piiText() })),
    total: measure("count"), next_cursor: partialFlag("non-null") })),
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratos tickets_list y deals_list`

#### [x] L6-05 — Dominio `intake`: `intakes_list` e `intakes_incomplete`
- **Repo/rama**: MCP · **Cubre**: MOC-10, MOC-08 (`expediente` PII sin rol). **Depende de**: L6-04
- **Archivos**: crear `contracts/intake.ts` (registrar en `index.ts`), modificar `fixtures.ts`, `contracts.test.ts`, `index.ts`.
- **RED**: fixtures (`intakes_list`: item con `telefono:"+520000000001"`, `session_id:"sesion-0001"`, `estado_informacion`, `ruta_cierre`, `proposito`, `area_detectada`, `faltantes:["a"]`, `intentos:2`, `estancamiento:0`, `actualizado_en`, `expediente:{campo1:"x",campo2:"y"}` (objeto abierto sintético), `checklist:[]`, `banderas:null`; `intakes_incomplete`: `{items:[{telefono,session_id,ruta_cierre,faltantes:["a","b"],motivo_decision:"texto",intentos:1,estancamiento:2,actualizado_en}],total:1}`). Tests: escenario spec "`expediente` no es dimensión ofrecible": `items.items.properties.expediente` tiene `x-pii:true` y **no** tiene `x-role`; `telefono` pii; `intentos`/`estancamiento` `count`; `actualizado_en` `time`; `ruta_cierre`/`proposito`/`area_detectada`/`estado_informacion` `dimension`; `faltantes` sin rol; `next_cursor` flag (list).
- **GREEN**:
  ```ts
  const intakeRow = () => ({ telefono: piiText(), session_id: dimension({ pii: true }), ruta_cierre: dimension(), intentos: measure("count"), estancamiento: measure("count"), actualizado_en: time(),
    faltantes: z.array(z.string()).nullish() });
  intake__intakes_list: envelope(obj({
    items: rowsArray("items", "Expedientes", obj({ ...intakeRow(), estado_informacion: dimension(), proposito: dimension(), area_detectada: dimension(),
      expediente: pii(z.record(z.string(), z.unknown()).nullable()).optional(),   // dato personal: sin x-role
      checklist: z.array(z.unknown()).nullish(), banderas: z.unknown().nullish() })),
    total: measure("count"), next_cursor: partialFlag("non-null") })),
  intake__intakes_incomplete: envelope(obj({
    items: rowsArray("items", "Expedientes incompletos", obj({ ...intakeRow(), motivo_decision: text() })), total: measure("count") })),
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratos intakes_list e intakes_incomplete`

#### [x] L6-06 — `x-requires-one-of`: `intakes_checklist` y `contacts_summary` (MOC-07)
- **Repo/rama**: MCP · **Cubre**: MOC-07. **Depende de**: L6-05
- **Archivos**: crear `contracts/requires.ts` (o sumar a `intake.ts`/`crm.ts`), modificar `index.ts`, `contracts.test.ts`, `fixtures.ts`.
- **RED**: (a) escenario spec: `toJson(OUTPUT_CONTRACTS["intake__intakes_checklist"])` tiene en la **raíz** `"x-requires-one-of":[["session_id","phone"]]`; `crm__contacts_summary` → `[["contact_id","phone"]]`; (b) ambas siguen validando STUB/`{}`/`{error}`/`{found:false}`; (c) **ajustar el test genérico "todo contrato declara ≥1 `x-rows`"** (L1-04 #3): se exceptúan los contratos que traen `x-requires-one-of` (son declaraciones de args, sin filas graficables); (d) `contractState` de esas tools en el front quedaría `no_rowsets` ("No expone filas para graficar") — comprobar con `extractRowSets` de un schema equivalente solo si no rompe la frontera de repos (si no, anotarlo en el reporte).
- **GREEN**:
  ```ts
  intake__intakes_checklist: requiresOneOf(envelope(obj({})), [["session_id", "phone"]]),
  crm__contacts_summary: requiresOneOf(envelope(obj({})), [["contact_id", "phone"]]),
  ```
  (forma de `data` **no observada**: no se contrata más que la declaración de args; quitar ambas de `OPAQUE_TOOLS`; fixtures = `EDGE_DATA.vacio` + un objeto sintético mínimo).
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): x-requires-one-of para checklist y resumen de contacto`

#### [x] L6-07 — `followup`/`delivery`: `followups_missing_folio` y `quotes_time_to_quote`
- **Repo/rama**: MCP · **Cubre**: MOC-10, MOC-08. **Depende de**: L6-06
- **Archivos**: crear `contracts/followup.ts` (registrar), modificar `contracts/delivery.ts`, `fixtures.ts`, `contracts.test.ts`, `index.ts`.
- **RED**: fixtures de `live-shapes.md` (`followups_missing_folio`: items `{deal_id,amount:"900.00",createdate,deal_currency_code,dealname,dealstage,hs_lastmodifieddate,hs_object_id,hubspot_owner_id,pipeline,owner_nombre}`, `total`, `next_cursor`; `quotes_time_to_quote`: `{sesiones_analizadas:5,sesiones_completo_sin_cotizar:2,tiempo_a_cotizacion_promedio_ms:null,tiempo_a_cotizacion_promedio_horas:null,nota:"…"}` — promedios **null** válidos). Tests: `amount` `mxn` + `x-numeric-string`; `next_cursor` flag; `owner_nombre` pii; quotes: record `tiempo_a_cotizacion`; promedios `ms`/`h` no aditivos, `null` valida.
- **GREEN**:
  ```ts
  followup__followups_missing_folio: envelope(obj({
    items: rowsArray("items", "Deals sin folio", obj({ deal_id: dimension(), amount: measureFromString("mxn"), createdate: time(), deal_currency_code: dimension(), dealname: text(),
      dealstage: dimension(), hs_lastmodifieddate: time(), hs_object_id: dimension(), hubspot_owner_id: dimension(), pipeline: dimension(), owner_nombre: piiText() })),
    total: measure("count"), next_cursor: partialFlag("non-null") })),
  delivery__quotes_time_to_quote: envelope(rowsRecord("tiempo_a_cotizacion", "Tiempo a cotización", {
    sesiones_analizadas: measure("count"), sesiones_completo_sin_cotizar: measure("count"),
    tiempo_a_cotizacion_promedio_ms: measure("ms", { agg: "avg", additive: false }),
    tiempo_a_cotizacion_promedio_horas: measure("h", { agg: "avg", additive: false }), nota: text() })),
  ```
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratos followups_missing_folio y quotes_time_to_quote`

#### [x] L6-08 — Tools de forma NO observada (según resultado de L6-01)
- **Repo/rama**: MCP · **Cubre**: MOC-10 ("forma no observada"). **Depende de**: L6-01, L6-07
- **Archivos**: modificar `contracts/index.ts` (y, si se contrata, el contrato + `fixtures.ts` + tests).
- **Procedimiento por tool** (`intents_misroutes`, `handoffs_stats`, `handoffs_sentiment_trend`, `exceptions_list`, `followups_list`, `followups_no_quote_sent`, `faq_unanswered`, `faq_coverage`, `jira__projects_list`, `confluence__spaces_list`): **a)** si L6-01 aportó la estructura real → contratar con el mismo ciclo RED→GREEN (plantillas: `sentiment_trend`: `items` array `{periodo: time({grain:"day",tz:"utc"}), sentimiento: dimension(), count: measure("count")}` + `interval`, `total_eventos`, `excluidos_sin_campo`; `handoffs_stats`: `items` `{motivo: dimension(), sentimiento: dimension(), count: measure("count")}` + `group_by`, `total_eventos`, `excluidos_sin_campo` — **solo** si la estructura real lo confirma) y quitar de `OPAQUE_TOOLS`; **b)** si no hay estructura (sin permiso o sigue vacía) → **cambiar el motivo** de `"pendiente L6"` a **`"forma no observada"`** (queda opaca). Excepción: `confluence__spaces_list` ya tiene motivo `TXT:` en L1-12 (no `"pendiente L6"`): si no se contrata, **dejarla como está**.
- **RED**: el test de L6-10 (cierre) exige que ninguna diga `"pendiente L6"`; mientras tanto el test de motivos válidos (L1-12) acepta `"forma no observada"`.
- **Aceptación**: cada una de las 10 queda contratada **o** con motivo `"forma no observada"`; verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `feat(mcp): contratar o marcar forma no observada (handoff/intake/faq/jira/confluence)`

#### [x] L6-09 — Lecturas que exigen ids (actividades CRM, jira, flow_*, contactos): decidir y marcar
- **Repo/rama**: MCP · **Cubre**: MOC-10. **Depende de**: L6-08
- **Archivos**: modificar `contracts/index.ts` (y contratos si hay estructura).
- **Qué**: `crm__contacts_notes_list`, `crm__contacts_tasks_list`, `crm__contacts_calls_list`, `crm__contacts_emails_list`, `crm__contacts_conversations`, `jira__issues_search`, `jira__issue_comments_list`, `obs__flow_health`, `obs__flow_failures`, `obs__flow_failure_hotspots`, `delivery__…` restantes con `"pendiente L6"`: todas exigen ids/consultas (datos personales o inferidos) y **no se sondearon**. Salvo que Thomas autorice y aporte estructura (L6-01 ampliado) → motivo **`"forma no observada"`**. Formas candidatas (de `exploration.md §1.4`, **no verificadas en vivo**) solo como referencia: notas `{contact_id,total,items:[{note_id,cuerpo(pii),timestamp}]}`, tareas `{items:[{task_id,subject,status,priority,timestamp}]}`, llamadas `{…duration_ms(ms),direction,disposition,timestamp}`, correos `{…subject,text(pii),direction,status,timestamp}`, `issues_search` `{items:[{key,summary,status,tipo,prioridad,asignado,proyecto,creado,actualizado}],total}`, `flow_failures` `{workflow_id,items:[{execution_id,iniciado_en,nodo_que_fallo,mensaje_error}],total,muestra_parcial}` (flag `muestra_parcial`), `flow_failure_hotspots` `{items:[{nodo,fallas}],muestra_parcial}`, `flow_health` record con `muestra_parcial`.
- **Aceptación**: ninguna con `"pendiente L6"`. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `chore(mcp): marcar lecturas que exigen ids como forma no observada`

#### [x] L6-10 — Cierre de exhaustividad y mock (MOC-06 (e), MOC-09)
- **Repo/rama**: MCP · **Cubre**: MOC-06 (cierre), MOC-09 (L6). **Depende de**: L6-09
- **Archivos**: modificar `contracts/contracts.test.ts`, `mock/fixtures.test.ts`.
- **RED/GREEN**: (a) poner `const L6_CLOSED = true;` (L1-12): el test "(cierre L6) ninguna opaca dice `pendiente L6`" se ejecuta y pasa; las únicas opacas son `STUB:`/`TXT:`/`forma no observada` con motivo no vacío; (b) el test del mock (`mock/fixtures.test.ts`) se **extiende** a **todas** las tools de `OUTPUT_CONTRACTS` que tengan fixture en `CONTRACT_FIXTURES` (no solo las 10): cada una valida y provee todos sus row sets; (c) el test genérico de fixtures exige fixture para toda tool contratada **salvo** las de `x-requires-one-of` sin row sets.
- **Aceptación**: verde. **Checkpoint**: `npm test` + `npm run typecheck`. **Commit**: `test(mcp): cierre de exhaustividad L6 y fixtures del mock`

#### [x] L6-11 — Checkpoint cruzado con el Dashboard (DASH, solo lectura)
- **Repo/rama**: DASH (no se modifica) · **Cubre**: criterio de aceptación L6. **Depende de**: L6-10
- **Pasos**: con el MCP en la rama (L6 completo), correr `npm test` y `npm run typecheck` en el DASH: el catálogo ahora tiene ≥ 10 + las nuevas tools contratadas; `mcpGateway.integration.test.ts` (incluido el test cruzado de L3-26) debe seguir verde y **no** cambiar. Verificar a mano (lectura) que `groupTools` pondría las nuevas tools como disponibles sin tocar el Dashboard.
- **Aceptación**: DASH verde sin cambios de código. Si algo falla → reportar el contrato culpable. **Commit**: ninguno.

#### [x] L6-12 — Revisión final y preparación del merge (sin mergear)
- **Repo/rama**: MCP + DASH · **Depende de**: L6-11
- **Pasos**: (1) en ambos repos, `npm test` + `npm run typecheck` verdes; (2) `git log --oneline` de cada rama: conventional commits, **sin** atribución de IA; (3) recorrer la **Definition of Done** (sección 6) y la matriz (sección 5) marcando cada ítem; (4) escribir el reporte final: resumen por lote, desvíos, preguntas Q-01…Q-09 con la decisión tomada; (5) **NO** hacer push ni merge: el merge del MCP a `main` **deploya a producción** y lo decide Thomas (revisión de Claude previa). `git status` limpio salvo los untracked previos (`.atl/`, `.claude/`, `openspec/`).
- **Aceptación**: reporte entregado; Thomas decide el merge. **Commit**: ninguno.

### 🛑 PUNTO DE PARADA L6 — checklist de revisión
- [x] Cada tool contratada en L6 tiene fixture sintética, tests de anotaciones y salió de `OPAQUE_TOOLS` (XOR verde).
- [x] Banderas: toda lista paginada con `next_cursor` → `partialFlag("non-null")`; PII (`telefono`, `owner_nombre`, `owner_id`, `cuerpo`, `expediente`, `respuesta`, `session_id`) con `x-pii`; `expediente` **sin** `x-role`.
- [x] `amount` con `measureFromString("mxn")`; promedios `null` válidos.
- [x] `x-requires-one-of` en `intakes_checklist` y `contacts_summary`.
- [x] Opacas restantes = solo `STUB:`/`TXT:`/`forma no observada`; **ninguna** `pendiente L6`.
- [x] L6-01 documentado (permiso concedido o no) y `live-shapes.md` sin valores ni datos personales. *(Evidencia: permiso de Thomas del 2026-10-30 anotado en L6-01; `live-shapes-2.md` registra solo claves y tipos; búsqueda de teléfonos/correos en `live-shapes*.md`: 0 coincidencias.)*
- [x] `npm test` + `npm run typecheck` verdes en MCP y DASH; nada mergeado.

---

## 4. Resumen de tareas por lote

| Lote | Tareas | IDs |
|---|---|---|
| L0 | 4 | L0-01 … L0-04 |
| L1 | 17 | L1-01 … L1-17 |
| L2 | 5 | L2-01 … L2-05 |
| L3 | 26 | L3-01 … L3-26 |
| L4 | 10 | L4-01 … L4-10 |
| L5 | 15 | L5-01 … L5-15 |
| L6 | 12 | L6-01 … L6-12 |
| **Total** | **89** | |

---

## 5. Matriz de trazabilidad (requisito → tarea) — cobertura 100% de las 53 IDs

| Requisito | Tareas |
|---|---|
| MOC-01 helpers | L1-01, L1-02 |
| MOC-02 test trazador | L0-03, L1-03 |
| MOC-03 sin `additionalProperties:false` | L1-02, L1-04 (loop sobre cada contrato), L1-05…L1-11 |
| MOC-04 STUB/`{error}`/`{found:false}`/`{}`/`null` | L1-02, L1-04, L1-10, L1-14 |
| MOC-05 10 tools actuales | L1-05, L1-06, L1-07, L1-08, L1-09, L1-10, L1-11, L1-14, L3-26 |
| MOC-06 opacas y exhaustividad | L0-04, L1-12, L6-08, L6-09, L6-10 |
| MOC-07 `x-requires-one-of` | L1-02 (helper), L6-06 |
| MOC-08 flags y PII | L1-07, L1-08, L1-09, L1-10, L1-11, L6-02…L6-07 |
| MOC-09 mock alineado | L1-15, L6-10 |
| MOC-10 resto de lecturas | L6-01…L6-09 |
| MOC-11 piso SDK | L0-02 |
| MTR-01 `registerTool` | L1-13 |
| MTR-02 `structuredContent` | L1-13, L1-14 |
| MTR-03 tests reescritos / lista `npm test` | L0-02, L1-13 |
| MTR-04 compatibilidad | L1-14, L1-16 |
| TCT-01 `ToolInfo.outputSchema` | L2-02 |
| TCT-02 `parseToolResult` | L2-03 |
| TCT-03 MCP sin contratos / integración | L2-04, L2-05 |
| TCT-04 piso SDK DASH | L2-01 |
| TCT-05 caché y dedupe | L4-09, L4-10 |
| TCT-06 `roundedRange` | L3-18 |
| BRD-01 validación y límites | L3-01, L3-02 |
| BRD-02 interfaz y memoria | L4-01 |
| BRD-03 archivo atómico | L4-03, L4-04 |
| BRD-04 arranque corrupto | L4-02 |
| BRD-05 mutex | L4-01, L4-04 |
| BRD-06 rutas | L4-06, L4-07 |
| BRD-07 `dataDir` | L4-05, L4-08 |
| BRD-08 solo configuración | L3-01 (tamaño de args), L4-06 |
| WDP-01 `extractRowSets` | L3-07, L3-08 |
| WDP-02 contrato/flags/aggs | L3-09 |
| WDP-03 `flattenRows`/unpivot | L3-10, L3-11 |
| WDP-04 `bucketTime` | L3-03, L3-04 |
| WDP-05 agregación | L3-05, L3-06 |
| WDP-06 `outerJoin` | L3-13, L3-14 |
| WDP-07 parcialidad/clasificación | L3-12 |
| WDP-08 `chartModel`/`formatByUnit` | L3-15, L3-16, L3-17 |
| WDP-09 `runWidget` | L3-22, L3-23, L3-24 |
| WDP-10 `validateWidget` | L3-19, L3-20 |
| WDP-11 `mapWithLimit` | L3-21 |
| WDP-12 `SLA_BREACHED` | L3-25 |
| WBU-01 Recharts/Vite | L5-01 |
| WBU-02 sub-vista aditiva | L5-14 |
| WBU-03 `boardsApi`/`callToolForWidget` | L5-03 |
| WBU-04 CRUD de tableros | L5-12 |
| WBU-05 conflicto 409 | L5-13 |
| WBU-06 `SourcePicker` | L5-07, L5-09 |
| WBU-07 editor / `widgetDraft` | L5-04, L5-05, L5-09, L5-10 |
| WBU-08 ejecución perezosa | L5-06, L5-13 |
| WBU-09 `ChartView` | L5-02, L5-08 |
| WBU-10 avisos y fuentes degradadas | L5-07, L5-11 |
| WBU-11 layout y orden | L5-06, L5-11, L5-13 |
| WBU-12 aceptación manual | L5-15 |

---

## 6. Definition of Done (global)

- [ ] **Todas** las tareas `[x]` y todas las revisiones de lote (L0…L6) aprobadas. *(Sin marcar: queda L5-15 abierta (validación manual de Thomas) y, con ella, el punto de parada L5; L6-01 ya está `[x]`. El merge a `main` de `feat/contracts-observed` y `feat/dashboard-contracts` del MCP también lo decide Thomas.)*
- [x] `npm test` y `npm run typecheck` **verdes** en **MCP** (rama `feat/output-contracts`) y **DASH** (rama `feat/widget-builder`); **nunca** se corrió build.
- [x] Las 10 tools de los widgets actuales exponen `outputSchema` con `x-role`/`x-rows` en `tools/list`; el 100% de las tools devuelve `structuredContent` (test e2e L1-14); STUB y `{error}` con `ok:true` **no** salen `isError`.
- [x] Al cierre de L6 toda lectura no-STUB está contratada **o** opaca con motivo `forma no observada`/`TXT:`; ninguna `pendiente L6`.
- [ ] Un usuario crea un tablero con un widget que cruza ≥3 fuentes por día y otro por dimensión en <2 min, sin tocar código (L5-15 con Thomas). *(Sin marcar: es una medición de uso real que solo se comprueba en la validación manual con Thomas; no hay evidencia automática de los <2 min.)*
- [x] El tablero persiste tras reiniciar el servidor y lo ve otro navegador con el mismo token; dos ediciones concurrentes producen **409**, nunca pérdida silenciosa; `boards.json.bak` y manejo de archivo corrupto probados.
- [x] Huecos siempre `null` (nunca 0) y cada aviso de la spec tiene test con texto literal y se ve en la UI; `pct`/tasas nunca se suman.
- [x] STUB/sin contrato **no** son seleccionables; una fuente que falla no rompe el resto del widget.
- [x] Una tool nueva del MCP con `outputSchema` aparece en el constructor **sin cambios en el Dashboard**.
- [x] Los 14 widgets fijos sin regresiones; el Dashboard funciona contra un MCP **sin** contratos.
- [x] Conventional commits **sin** atribución de IA; ningún commit en `main` del MCP; sin push/merge sin orden de Thomas.
- [x] No se leyó ni escribió `.env`; no hay secretos ni datos personales en fixtures, logs ni commits.
- [x] Preguntas Q-01…Q-09 revisadas con Thomas (defaults aprobados el 2026-10-05; ver §3).

---

## 7. Mapa de archivos

### MCP (`C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`)
| Acción | Archivo | Tarea |
|---|---|---|
| Modificar | `package.json` (SDK `^1.30.0` + línea `test`) · `package-lock.json` (entrada raíz) | L0-02 … L1-15 |
| Crear | `src/packageJson.test.ts` | L0-02 |
| Crear | `src/zodV4Tracer.test.ts` | L0-03 |
| Modificar | `src/readOnlyOps.test.ts` | L0-04 |
| Crear | `src/outputContracts.ts` | L1-01, L1-02 |
| Crear | `src/outputContracts.test.ts` | L1-01 … L1-03, L1-14 |
| Crear | `src/contracts/jsonSchemaUtils.ts` | L1-01, L1-04, L1-09 |
| Crear | `src/contracts/shared.ts` | L1-04 |
| Crear | `src/contracts/fixtures.ts` | L1-04 … L6-07 |
| Crear | `src/contracts/index.ts` | L1-04, L1-12, L6-* |
| Crear | `src/contracts/contracts.test.ts` | L1-04 … L1-12, L6-06, L6-10 |
| Crear | `src/contracts/obs.ts` | L1-05, L1-06, L1-08, L1-09 |
| Crear | `src/contracts/handoff.ts` | L1-06, L6-02 |
| Crear | `src/contracts/crm.ts` | L1-07, L6-04 |
| Crear | `src/contracts/conversations.ts` | L1-10, L6-03 |
| Crear | `src/contracts/delivery.ts` | L1-11, L6-07 |
| Crear | `src/contracts/intake.ts` | L6-05 |
| Crear | `src/contracts/followup.ts` | L6-07 |
| Crear (opcional) | `src/contracts/requires.ts` | L6-06 |
| Modificar | `src/registerTools.ts` | L1-13 |
| Reescribir | `src/registerTools.test.ts` | L1-13, L1-16 |
| Modificar | `mock/fixtures.ts` | L1-15 |
| Crear | `mock/fixtures.test.ts` | L1-15, L6-10 |
| **No tocar** | `src/opsCatalog.ts`, `src/readOnlyOps.ts` (solo su test), `src/index.ts`, `src/httpServer.ts`, `src/n8nClient.ts` | — |

### DASH (`C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`)
| Acción | Archivo | Tarea |
|---|---|---|
| Modificar | `package.json` · `package-lock.json` (SDK `^1.31.0`; `recharts ~2.15.4`) | L2-01, L5-01 |
| Crear | `server/src/packageFloor.test.ts` | L2-01 |
| Modificar | `server/src/tools.ts`, `server/src/tools.test.ts` | L2-02, L2-03 |
| Modificar | `server/src/app.test.ts` | L2-04 |
| Modificar | `server/src/mcpGateway.integration.test.ts` | L2-05, L3-26 |
| Crear | `server/src/boardLimits.ts`, `server/src/boardSchema.ts`, `server/src/boardSchema.test.ts` | L3-01, L3-02 |
| Crear | `server/src/boardStore.ts`, `server/src/boardStore.test.ts` | L4-01 … L4-04 |
| Modificar | `server/src/app.ts` | L4-06, L4-07 |
| Crear | `server/src/boardsRoutes.test.ts` | L4-06, L4-07 |
| Modificar | `server/src/config.ts`, `server/src/config.test.ts` | L4-05 |
| Crear | `server/src/gitignore.test.ts` | L4-05 |
| Modificar | `server/src/index.ts` | L4-08 |
| Modificar | `server/src/toolService.ts`, `server/src/toolService.test.ts` | L4-09, L4-10 |
| Modificar | `.gitignore` (`data/`), `env.example`, `README.md` | L4-05, L4-08 |
| Crear | `web/src/lib/boardTypes.ts` | L3-02 |
| Crear (+`.test.ts`) | `web/src/lib/timeBuckets.ts`, `aggregate.ts`, `rowSets.ts`, `flatten.ts`, `partial.ts`, `join.ts`, `chartModel.ts`, `validateWidget.ts`, `concurrency.ts`, `runWidget.ts` | L3-03 … L3-24 |
| Crear | `web/src/lib/pipelineFixtures.ts` (apoyo de tests, no es test) | L3-07, L3-19, L3-22 |
| Modificar (+test) | `web/src/lib/format.ts` (`formatByUnit`), `web/src/lib/widgets.ts` (`roundedRange`), `web/src/lib/widgetViews.ts` (`SLA_BREACHED`) | L3-17, L3-18, L3-25 |
| Modificar (+test) | `web/src/lib/api.ts` (`boardsApi`, `callToolForWidget`) | L5-03 |
| Crear (+`.test.ts`) | `web/src/lib/widgetDraft.ts`, `boardLayout.ts`, `runRegistry.ts`, `sourcePicker.ts`, `dataSub.ts` | L5-04 … L5-07, L5-14 |
| Crear | `web/src/lib/viteConfig.test.ts`, `web/src/lib/stylesPalette.test.ts` | L5-01, L5-02 |
| Crear | `web/src/components/ChartView.tsx`, `SourcePicker.tsx`, `SourceEditor.tsx`, `WidgetEditor.tsx`, `BoardWidgetCard.tsx`, `BoardsView.tsx` | L5-08 … L5-13 |
| Modificar | `web/src/views/DataView.tsx`, `web/src/App.tsx` | L5-14 |
| Modificar | `web/src/styles.css`, `web/vite.config.ts` | L5-01, L5-02 |
| **No tocar** | `web/src/lib/dataShape.ts`, `web/src/components/WidgetBody.tsx`, `server/src/mcpGateway.ts` (salvo tipos), `.env` | — |

Archivos del diseño que **no** se crean (R-29): `web/src/lib/pipeline/*`, `args.ts`, `warnings.ts`, `pivotScalars.ts`, `schemaWalk.ts`, `useSeriesPalette.ts`, `useWidgetData.ts`, `boardsApi.ts`, `components/boards/*`.


