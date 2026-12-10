# Propuesta: widget-builder (constructor de gráficos en "Datos")

Fecha: 2026-10-02 · Store: openspec · Engram: `dashboard-mcp` / `sdd/widget-builder/proposal`
Base: `exploration.md` (misma carpeta). Repos: **DASH** = `Dashboard-MCP`, **MCP** = `MCP`.

## 1. Intent

La PM quiere que, dentro de la vista **Datos**, el equipo arme sus propios gráficos, que **persistan** y sean **compartidos**: crear un widget, elegir datos de N fuentes, cruzarlos (ej. ventas × tiempo) y elegir tipo de gráfico (barras, líneas, torta, tabla).
Requisito firme de Thomas: el cruce NO es "tool × tiempo" sino **TOOL × TOOL × … × llave** (N fuentes), aceptando que habrá combinaciones sin sentido, porque el catálogo de tools va a crecer.

Problema de fondo: hoy los 14 widgets están hardcodeados (`web/src/lib/widgets.ts` + `widgetViews.ts`) y la única "inteligencia" sobre la forma de los datos es una heurística (`dataShape.detectShape`). Para que un constructor genérico escale con tools nuevas, **la forma de los datos tiene que ser un contrato declarado por el MCP**, no adivinada por el front.

## 2. Decisiones firmes (no se reabren)

| # | Decisión |
|---|---|
| D1 | Cada tool del MCP declara `outputSchema` con **zod/v4** (`import { z } from "zod/v4"`) y `.meta({"x-role":"time"\|"dimension"\|"measure","x-unit":…,"x-rows":…})`. El MCP emite `structuredContent` = el MISMO envelope `{ok,data,error?,trace_id,took_ms?,job_id?}` que sigue yendo en `content[0].text` (compatibilidad). **Cero heurística** para clasificar; `detectShape` queda solo como fallback del render genérico existente. Requiere migrar `server.tool` → `server.registerTool`. |
| D2 | Tableros **compartidos** por todo el equipo (un `DASHBOARD_TOKEN`, sin usuarios), JSON en el servidor del dashboard: `DASHBOARD_DATA_DIR` (default `./data`, gitignored), escritura atómica tmp+rename con reintento en Windows (`EPERM`/`EBUSY`), mutex en proceso, `version` por tablero → **409** en conflicto, backup `.bak`. |
| D3 | `x-rows` es un **marcador en el nodo** (array/mapa/record) y la ruta se deriva al recorrer el schema (Opción B de la exploración). Mapas declaran `x-key` (nombre + rol de la clave). |
| D4 | Tools STUB de n8n (`{mensaje:"TODO…"}`) y respuestas con `{error}` / `{found:false}` **no aparecen** (ocultas/deshabilitadas) en el constructor. Schemas registrados **permisivos** (`looseObject`, `optional`, `nullable`); la rigurosidad vive en **tests de contrato**. |
| D5 | **Recharts 2.15.x** (React 18, sin peer `react-is`), agregado a `optimizeDeps.include` en `web/vite.config.ts` (bug previo "Outdated Optimize Dep"). |
| D6 | UI: **sub-vista dentro de Datos** (no pestaña nueva). |
| D7 | Cruce = **full outer join** por una llave (tiempo con grano hora/día/semana, u otra dimensión); huecos en `null` (**nunca 0**); avisos explícitos. Pipeline puro en `web/src/lib`: aplanar → clasificar → unir → agregar → graficar, con **Strict TDD** (`node:test` vía `tsx`). |
| D8 | Sondeo en vivo de tools de solo lectura contra n8n de producción, **solo estructura, sin valores** → `live-shapes.md`. Es prerrequisito para fijar el schema de cada tool (corre en paralelo, no bloquea esta propuesta). |
| D9 | Entrega por **rama**; el MCP deploya a producción en push a `main` → **nunca** trabajar en `main` del MCP. Implementa DeepSeek con specs/diseño/tareas ultra detallados; Claude revisa. Lotes chicos, ordenados, con criterios de aceptación. Conventional commits sin atribución de IA. |

## 3. Alcance

### In scope
1. **MCP**: `registerTool` para las 95 tools; `structuredContent` en todas; módulo de contratos zod/v4 con helpers de roles; `outputSchema` contratado para las tools de los widgets actuales (lote 1) y luego el resto de lecturas no-STUB; schema "opaco" explícito para lo no contratado; test de exhaustividad; mock alineado a formas reales; piso de SDK `^1.30.0`.
2. **DASH server**: `outputSchema` en `ToolInfo`; `parseToolResult` prefiere `structuredContent` (fallback al texto); `BoardStore` en archivo + rutas `/api/boards*` (CRUD, 409); `dataDir` en config; caché de lecturas idénticas en `ToolService` con `from/to` redondeados; piso de SDK `^1.31.0`.
3. **DASH web**: pipeline puro (`rowSets`, `flatten`, `timeBuckets`, `aggregate`, `join`, `partial`, `chartModel`, `validateWidget`, tipos de tablero) con TDD; sub-vista "Mis tableros" en Datos con editor de widget (elegir N fuentes, row set, medidas + agregación, llave, grano, tipo de gráfico, args vía `ToolForm`), `ChartView` con Recharts (bar/line/pie/table, eje secundario por unidad), avisos visibles; paleta `--series-1..8` claro/oscuro.
4. Despivotado de **records de escalares** (funnel, error_rate) como row set `kind:"record"` (ver P2).

### Out of scope
- Usuarios, permisos por tablero, historial de versiones más allá de `.bak`.
- Ejecución/caché de widgets del lado servidor (`/api/widgets/:id/data`); el pipeline corre en el navegador.
- Reescribir los 14 widgets existentes (siguen con `WidgetBody`; migración futura opcional).
- Inferencia de schemas a partir de muestras; fórmulas/medidas calculadas por el usuario; filtros por valor; exportar CSV/PNG; drag & drop de layout.
- Contratos para STUB (plates, vehicles, delivery quotes/emails, metrics_conversion, jobs, intents_classify) hasta que n8n las implemente.
- Tests de componentes React (no hay jsdom/RTL; los componentes se mantienen finos).

## 4. Capabilities

### New Capabilities
- `mcp-output-contracts`: `outputSchema` zod/v4 por tool con `x-role`/`x-unit`/`x-rows`/`x-key`/`x-grain`; `structuredContent` = envelope; schema opaco para no contratadas; exhaustividad por test.
- `board-persistence`: tableros compartidos en JSON (`DASHBOARD_DATA_DIR`), escritura atómica, mutex, `version`/409, `.bak`, recuperación de archivo corrupto, rutas `/api/boards*` autenticadas, límites (≤50 widgets/tablero, ≤6 fuentes/widget).
- `widget-data-pipeline`: funciones puras schema → row sets → filas planas → buckets de tiempo → agregación → full outer join N-ario → modelo de gráfico, con avisos tipados.
- `widget-builder-ui`: sub-vista en Datos para crear/editar/borrar tableros y widgets, ejecutar N fuentes vía `/api/tools/:name/call` y renderizar con Recharts.

### Modified Capabilities
- `tool-catalog` (DASH): `ToolInfo` expone `outputSchema`; `parseToolResult` prefiere `structuredContent`. (No hay specs previas en `openspec/specs/`; sdd-spec la crea como delta/nueva.)
- `mcp-tool-registration` (MCP): registro vía `registerTool`, annotations en `config.annotations`, respuesta con `structuredContent`.

## 5. Enfoque técnico por repo

### MCP
- `src/outputContracts.ts` (nuevo): helpers `time(grain?)`, `dimension()`, `measure(unit, aggDefault?)`, `rowsArray(id,label,item)`, `rowsMap(id,label,key,value)`, `rowsRecord(id,label,shape)`, `partialFlag()`, `envelope(dataSchema)`; todos con `z.looseObject` y campos `optional().nullable()`. Tabla `OUTPUT_CONTRACTS: Record<toolName, schema>` + `OPAQUE_TOOLS` explícito.
- `x-unit` cerrado: `count|pct|mxn|ms|s|h|score`. Las tasas (`pct`) y percentiles/promedios llevan `x-agg-default:"avg"` y marca de "no aditiva".
- Campos de tiempo tipados `string` (llegan ISO con offset CDMX por `timezone.ts`); `x-grain` en tiempos ya bucketizados (`periodo`, `por_dia`) y `x-tz:"utc"` donde n8n bucketiza en UTC (`handoffs_sentiment_trend`, `intents_distribution` con `group_by`).
- Flags de muestra parcial declarados (`x-flag:"partial"`) en `muestra.parcial`, `muestra_parcial`, `truncado`, `pagina_completa`, `next_cursor` (ver P1).
- `registerTools.ts`: `registerTool(name, {description, inputSchema?, outputSchema, annotations}, cb)`, conservando la rama con/sin params; devuelve `structuredContent: result`.
- Tests: reescribir `registerTools.test.ts` (fake `registerTool`); nuevo `outputContracts.test.ts` (primer test rojo con `InMemoryTransport` que pruebe `.meta()` en `tools/list` y `structuredContent` en `tools/call`); exhaustividad lectura ∈ contratadas ∪ opacas; cada fixture del mock valida contra su schema. **Agregar cada test nuevo a la lista explícita de `npm test`** en `package.json`.

### DASH server
- `tools.ts`: `outputSchema?` en `McpTool`/`ToolInfo`; `parseToolResult` usa `structuredContent` si es objeto con `ok`, si no el texto.
- `boardSchema.ts` (puro, sin `node:*`, reexportado como tipos al front) + `boardStore.ts` (archivo único `boards.json`; interfaz con implementación en memoria para tests).
- `app.ts`: `GET /api/boards`, `POST /api/boards`, `GET|PUT|DELETE /api/boards/:id` (`PUT` con `baseVersion` → 409 `{error:"version_conflict", board}`); errores con el formato `{error, message?}` existente; validación zod.
- `config.ts`: `dataDir` (env opcional, resuelto en `index.ts` para mantener `loadConfig` puro). `.gitignore` + `env.example` + README.
- `toolService.ts`: caché/dedupe por `tool + hash(args)` con TTL corto; el front redondea `from/to` (hora) para que la clave coincida.

### DASH web
- `web/src/lib/*.ts` puros con `.test.ts` colocados (lista en §6, lote 3).
- Componentes finos: `BoardsView.tsx`, `WidgetEditor.tsx`, `SourcePicker.tsx` (solo tools `readOnly` con row sets; STUB/sin contrato deshabilitadas con motivo), `ChartView.tsx` (lazy + `Suspense`, ancho mínimo para pestañas `hidden`, `connectNulls={false}`, torta con "Otros" por cardinalidad), reutiliza `ToolForm.tsx`/`schemaForm.ts` y `format.ts` (`formatByUnit`).
- Respuesta de una fuente con `{error}`/`{found:false}`/STUB en tiempo de ejecución → la fuente queda vacía con aviso, el resto del widget se dibuja.

## 6. Plan de entrega (lotes)

Cada lote = rama + PR chico, tests verdes (`npm test` + `npm run typecheck`), sin build. MCP: rama `feat/output-contracts`, merge a `main` **solo** con el lote completo y revisado (deploy automático).

| Lote | Repo | Contenido | Depende de | Criterio de aceptación |
|---|---|---|---|---|
| L0 | MCP | Prerrequisito: `live-shapes.md` disponible para las tools del lote | D8 (en curso) | Cada tool a contratar tiene su forma real documentada; divergencias con el mock listadas |
| L1 | MCP | `outputContracts.ts` + `registerTool` + `structuredContent` + contratos de las 10 tools de los widgets actuales (intents_distribution, pipeline_stats, metrics_funnel, sessions_active, handoffs_response_time, metrics_latency, metrics_handoff_rate, errors_list, ai_runs, deliveries_list) + resto marcado opaco + mock alineado + tests + piso SDK | L0 | `tools/list` expone `outputSchema` con `x-*` para las 10; todas las tools devuelven `structuredContent`; un STUB y un `{error}` siguen saliendo `ok:true` sin `isError`; exhaustividad verde; `mcpGateway.integration.test.ts` del DASH sigue verde |
| L2 | DASH | `ToolInfo.outputSchema`, `parseToolResult` con `structuredContent`, piso SDK | L1 (tolera MCP viejo) | Tests de `tools.test.ts` cubren ambos caminos; con MCP sin schema la app funciona igual |
| L3 | DASH web | Pipeline puro TDD: `rowSets` → `flatten` → `timeBuckets` → `aggregate` → `join` → `partial` → `chartModel` → `validateWidget` | L1 (formas), no código | Cada función con test rojo primero; casos: mapa `por_dia`, array anidado, record despivotado, `null` preservado, join de 3 fuentes con huecos, avisos (sin dimensión, parcial, sin coincidencias, UTC vs CDMX, unidades distintas → eje secundario), `pct` nunca sumado |
| L4 | DASH server | `boardSchema` + `BoardStore` + rutas + `dataDir` + caché de lecturas | — (paralelo a L3) | 401 sin token, 400 `invalid_body`, 404, 409 con tablero actual; escritura atómica probada con fallo simulado entre tmp y rename; `.bak` generado; archivo corrupto se aparta y arranca vacío; límites aplicados |
| L5 | DASH web | Recharts 2.15.x + `optimizeDeps`, sub-vista en Datos, editor, `ChartView`, estilos/paleta | L2, L3, L4 | Verificación manual con Thomas en `npm run dev:web`: crear tablero, widget de 2+ fuentes cruzadas por día, recargar y verlo persistido desde otro navegador; STUB no seleccionables; sin pantalla en blanco |
| L6 | MCP | Contratos del resto de lecturas no-STUB, en tandas por dominio (prioridad: sentiment_trend, sessions_list, tickets_list, deals_list, handoffs_list/stats, intakes, crm actividades, jira) | L0 por tool, L1 | Opacas restantes = solo STUB/TXT justificadas en el test |

## 7. Áreas afectadas

| Área | Impacto |
|---|---|
| `MCP/src/registerTools.ts`, `registerTools.test.ts` | Modificado (registerTool, structuredContent) |
| `MCP/src/outputContracts.ts` (+test) | Nuevo |
| `MCP/mock/fixtures.ts`, `MCP/package.json` | Modificado (formas reales, lista de tests, piso SDK) |
| `DASH/server/src/tools.ts`, `toolService.ts`, `app.ts`, `config.ts`, `index.ts` | Modificado |
| `DASH/server/src/boardSchema.ts`, `boardStore.ts` (+tests) | Nuevo |
| `DASH/web/src/lib/{rowSets,flatten,timeBuckets,aggregate,join,partial,chartModel,validateWidget,boardTypes}.ts` (+tests) | Nuevo |
| `DASH/web/src/views/DataView.tsx`, `components/{BoardsView,WidgetEditor,SourcePicker,ChartView}.tsx`, `lib/api.ts`, `styles.css` | Nuevo/Modificado |
| `DASH/web/vite.config.ts`, `package.json`, `.gitignore`, `env.example`, `README.md` | Modificado |

## 8. Riesgos y mitigaciones

| Riesgo | Prob. | Mitigación |
|---|---|---|
| STUB/`{error}`/`{found:false}` con `ok:true` fallan la validación del SDK → `isError` genérico y se pierden los avisos actuales | Alta | Schemas permisivos (D4); test explícito "STUB valida y no es isError"; rigor en tests de contrato con fixtures reales |
| zod v4 output emite `additionalProperties:false` → clientes que cacheen validadores rechazan campos nuevos de n8n | Alta | `z.looseObject` obligatorio; test que recorre el JSON Schema y falla si encuentra `additionalProperties:false` |
| Tasas/percentiles agregados como promedio simple o sumados | Media | `x-agg-default:"avg"` + marca no aditiva; el editor no ofrece `sum` para `pct`/`s`/`ms` de percentiles; aviso "agregación aproximada" |
| Truncados silenciosos: sessions 500, deliveries 200, errors 100, pipeline 1.ª página (100), latency 250 ejecuciones, classifications 500 | Alta | `x-flag:"partial"` + `detectPartial` → aviso visible "muestra parcial" en el widget |
| Carga N fuentes × widgets × visitantes sobre n8n (latency/ai_runs pesadas) | Media | Caché/dedupe en `ToolService` con `from/to` redondeados a la hora; ≤6 fuentes/widget; carga perezosa por tablero visible |
| Mock desalineado con n8n real (tests verdes, prod roto) | Alta | L0 obligatorio; alinear `fixtures.ts`; cada fixture valida contra su schema |
| Deploy automático del MCP en push a `main` | Alta | Rama dedicada; merge solo con lote completo y revisado; DASH tolera MCP sin `outputSchema` ("esta tool aún no declara contrato") |
| Desfase de huso (UTC vs CDMX) al cruzar por día | Media | `x-tz` en el schema; aviso al cruzar fuentes con distinto huso; bucketing por reloj local del string, sin `Date` |
| Sin tests de componentes React | Media | Toda la lógica en `web/src/lib` puro con TDD; componentes finos; verificación manual guiada en L5 |
| Edición concurrente/borrado accidental (token único) | Media | `version`/409, `.bak`, confirmación de borrado, límites de tamaño, solo configuración (sin datos de clientes) |
| `ResponsiveContainer` mide 0×0 en vista `hidden` | Media | Montar el gráfico solo visible + `minWidth` |
| Test nuevo del MCP no agregado a la lista explícita de `npm test` | Media | Criterio de aceptación de cada lote MCP; revisión de `package.json` |
| Piso `^1.12.0` del SDK permite instalar versión sin `registerTool` | Baja | Subir pisos (MCP `^1.30.0`, DASH `^1.31.0`) |

## 9. Rollback

- **MCP**: revert del merge en `main` (redeploy automático a la versión anterior). `content[0].text` no cambia, así que el DASH y el chat IA siguen funcionando aun a mitad de camino.
- **DASH server**: revert de la rama; `data/boards.json` queda en disco sin efecto (no se borra). `parseToolResult` cae al texto si no hay `structuredContent`.
- **DASH web**: la sub-vista es aditiva; revert del lote L5 deja los 14 widgets actuales intactos. Recharts se quita de `package.json`/`optimizeDeps`.
- Datos: restaurar `boards.json.bak` si una escritura deja el archivo inválido.

## 10. Criterios de éxito

- [ ] Las 10 tools de los widgets actuales exponen `outputSchema` con `x-role` en `tools/list`, y el 100% de las tools devuelve `structuredContent` (test).
- [ ] Al cierre de L6, toda lectura no-STUB está contratada; las opacas están listadas y justificadas en el test de exhaustividad.
- [ ] Un usuario crea un tablero con un widget que cruza ≥3 fuentes por día y otro por dimensión, en <2 min, sin tocar código.
- [ ] El tablero persiste tras reiniciar el servidor y es visible para otro navegador con el mismo token; dos ediciones concurrentes producen 409, nunca pérdida silenciosa.
- [ ] Huecos se muestran como `null` (sin línea/barra), nunca 0; cada caso de aviso de D7 tiene test y se ve en la UI.
- [ ] STUB/sin contrato no son seleccionables; una fuente que falla en ejecución no rompe el resto del widget.
- [ ] Una tool nueva del MCP con `outputSchema` aparece en el constructor **sin cambios en el dashboard**.
- [ ] `npm test` y `npm run typecheck` verdes en ambos repos en cada lote; los 14 widgets actuales sin regresiones.

## 11. Preguntas abiertas residuales (con recomendación)

| # | Pregunta | Recomendación |
|---|---|---|
| P1 | ¿Marcar flags de muestra parcial con `x-flag:"partial"` en el schema o hardcodear nombres conocidos? | **`x-flag`**: coherente con D1 (cero heurística) y escala a tools nuevas. Fallback por nombres solo para MCP viejo. |
| P2 | ¿El despivotado de records de escalares (funnel, error_rate, response_time) entra en el alcance inicial? | **Sí, en L3** (`kind:"record"`): es barato en el pipeline y sin él el funnel, uno de los widgets clave, no se puede cruzar. |
| P3 | ¿Subir pisos del SDK (`^1.30.0` MCP / `^1.31.0` DASH)? | **Sí**, en L1/L2: una línea, evita fallo silencioso al regenerar lockfiles. |
| P4 | ¿Un único `boards.json` o un archivo por tablero? | **Único `boards.json`** (volumen bajo, mutex lo cubre, `.bak` simple); el `version` es por tablero igual. Migrable a archivo-por-tablero sin cambiar la API. |
