# Verification Report

**Change**: widget-builder
**Version**: specs de 6 capabilities (53 requisitos), sin versionado propio
**Mode**: Strict TDD (config del proyecto). La disciplina RED-first NO es auditable desde el historial (ver Hallazgos); se verificó el resultado, no el proceso.
**Artifact store**: openspec · Fecha: 2026-10-30
**Repos**: Dashboard `feat/widget-builder` (HEAD `adec735`, árbol limpio) · MCP: worktrees `MCP-wt-dashboard` (`feat/dashboard-contracts` = main + títulos) y `MCP-wt-contracts` (`feat/contracts-observed` = main + 3 contratos). Solo lectura en MCP.

---

### Completeness

| Metric | Value |
|--------|-------|
| Tareas totales (`tasks.md`) | 89 |
| Tareas `[x]` | 87 |
| Tareas `[ ]` | 2 |
| Ítems de checklist de lote / DoD sin marcar | 4 (L5 §2705, L6 §2851, DoD §2933 y §2937) |

Tareas incompletas:
- **L5-15** Verificación manual guiada con Thomas (WBU-12): pendiente de confirmación humana en el chat. No se puede marcar `[x]` sin ella (lo dice la propia tarea).
- **L6-01** Re-sondeo de formas no observadas: existe `live-shapes-2.md` (sondeo del 2026-10-30, 9 tools, solo forma) y L6-08 ya la consumió, pero la casilla sigue `[ ]` y el checklist L6 (línea 2851) también. Es un descuido de bookkeeping; no hay forma de verificar desde acá que el permiso explícito de Thomas se pidió en el chat (la tarea lo exige textualmente).

Ninguna tarea de implementación está sin hacer. Las 87 marcadas tienen su commit (`git log` del Dashboard) y los tests correspondientes existen y pasan.

---

### Build & Tests Execution

**Build**: ➖ NO ejecutado por regla (prohibido `npm run build`).

**Typecheck**: ✅ `npm run typecheck` (`tsc --noEmit`) exit 0 en Dashboard, `MCP-wt-dashboard` y `MCP-wt-contracts`.

**Tests**:
| Repo | Resultado |
|---|---|
| Dashboard (`npm test`) | ✅ 520 pass / 0 fail / 0 skipped / 0 cancelled (≈14 s) |
| `MCP-wt-dashboard` (`npm test`) | ✅ 135 pass / 0 fail / 0 skipped |
| `MCP-wt-contracts` (`npm test`) | ✅ 134 pass / 0 fail / 0 skipped |

**Coverage**: ➖ no disponible (el proyecto no tiene herramienta de cobertura configurada).
**E2E Playwright** (`e2e/boards.spec.ts`, 7 tests (a)…(j)): existen pero NO se ejecutaron (requieren servidores y navegador).

---

### Spec Compliance Matrix (requisito → implementación → test → estado)

Criterio: CUMPLE = implementado y hay test(s) que pasan y cubren los escenarios; PARCIAL = lógica pura testeada pero la parte de UI/wiring o un escenario solo se verificó leyendo código; NO VERIFICABLE = depende de UI en navegador/persona; NO CUMPLE = contradice la spec.

Rutas MCP: `MCP-wt-dashboard\src\...`. Rutas Dashboard: relativas al repo.

#### mcp-output-contracts (MOC)

| Req | Implementación | Tests (archivo > nombre) | Estado |
|---|---|---|---|
| MOC-01 helpers | `src/outputContracts.ts` (funciones planas, R-01) | `outputContracts.test.ts` > "time({grain,tz}) anota rol…", "measure no aditiva con agg explícito", "measure('count') aditiva no emite x-additive…", "unidad fuera de la lista cerrada lanza", "documenta dónde cae la meta…" | CUMPLE |
| MOC-02 trazador | `outputContracts.test.ts`, `zodV4Tracer.test.ts` | "MOC-02 tools/list expone anotaciones…", "MOC-02 tools/call devuelve structuredContent", `zodV4Tracer` > "tools/list expone x-* de zod/v4…" | CUMPLE |
| MOC-03 sin `additionalProperties:false` | `obj()` = `looseObject` | `contracts/contracts.test.ts` > "MOC-03: ningún contrato ni opaqueContract emite additionalProperties:false", "STUB valida en funnel y un campo nuevo de n8n no rompe" | CUMPLE |
| MOC-04 STUB/error/found:false/{}/null | `envelope` + `EDGE_DATA` | `contracts.test.ts` > "MOC-04: STUB/error/found:false/{}/null/data ausente validan…"; `outputContracts.test.ts` > "e2e: STUB no pasa a isError", "e2e: {error} embebido no es isError", "e2e: STUB/{}/error/found:false/null validan… en las 10" | CUMPLE |
| MOC-05 10 contratos | `src/contracts/{obs,handoff,crm,conversations,delivery}.ts` | `contracts.test.ts` > handoff_rate (4 tests: por_dia mapa, no aditiva, ids/rutas, forma rota), funnel, response_time, pipeline_stats (flag polaridad, row sets, por_etapa objeto), latency, errors, ai_runs, sessions_active, intents_distribution, deliveries (PII); e2e "tools/list expone outputSchema en las 95…" | CUMPLE |
| MOC-06 opacas + exhaustividad | `src/contracts/index.ts` (`OUTPUT_CONTRACTS`, `OPAQUE_TOOLS`, `outputSchemaFor`; R-10/R-11) | `contracts.test.ts` > "exhaustividad: toda lectura está en OUTPUT_CONTRACTS XOR OPAQUE_TOOLS", "ni … referencian tools inexistentes ni escrituras", "todo motivo … no vacío", "outputSchemaFor: contrato, opaco, escritura y nombre inexistente" | CUMPLE |
| MOC-07 `x-requires-one-of` | `requiresOneOf` + checklist/contacts_summary (`intake.ts`, `crm.ts`) | `outputContracts.test.ts` > "requiresOneOf agrega x-requires-one-of…"; `contracts.test.ts` > "x-requires-one-of en checklist y contacts_summary" | CUMPLE |
| MOC-08 flags y PII | `partialFlag`, `pii`, `x-pii` en contratos | `contracts.test.ts` > "handoffs_list: cursor, PII y roles", "sessions_list: cursor, PII…", "intakes_list: expediente PII sin rol…", "followups_missing_folio…", deliveries | CUMPLE |
| MOC-09 mock alineado | `mock/fixtures.ts` | `mock/fixtures.test.ts` > "cada fixture del mock valida contra su contrato y cubre sus row sets", "fixtures alineadas: pipeline por_etapa objeto y sessions_active con items"; Dashboard `mcpGateway.integration.test.ts` > "integración: outputSchema con x-rows visible y callTool ok" | CUMPLE |
| MOC-10 resto de lecturas | contratos L6 en `crm/handoff/conversations/intake/followup/delivery.ts` | `contracts.test.ts` > "deals_list: monto string, cursor y roles", "(cierre L6) ninguna opaca dice 'pendiente L6'", etc. | PARCIAL: en `main` las prioritarias `handoffs_stats`, `handoffs_sentiment_trend` y `followups_list` siguen opacas ("forma no observada"). Su contrato existe solo en `feat/contracts-observed` (commit `cdf3ea3`, sin mergear). `jira__issues_search` y `obs__flow_*` quedan opacas por la cláusula de MOC-10 (permitido) |
| MOC-11 piso SDK | `package.json` `^1.30.0` | `packageJson.test.ts` > "piso del SDK ^1.30.0 (MOC-11)" | CUMPLE |

#### mcp-tool-registration (MTR)

| Req | Implementación | Tests | Estado |
|---|---|---|---|
| MTR-01 `registerTool` | `src/registerTools.ts:32-52` (`registerTool`, `inputSchema` solo con params, `outputSchema`, `annotations`) | `registerTools.test.ts` > "registra una tool por op, todas con readOnlyHint booleano y outputSchema", "con params: inputSchema es el params de la op…", "sin params (crm__owners_list): omite inputSchema…" (R-19), "no usa server.tool (deprecado)" | CUMPLE (modo por defecto). Desvíos aditivos no previstos por la spec: `title` (rama de títulos) y interruptor `MCP_OUTPUT_SCHEMAS=off` que omite `outputSchema` |
| MTR-02 `structuredContent` | `registerTools.ts:12-14` (`JSON.parse(text)`, R-14) | "éxito: structuredContent idéntico y isError falso", "error: isError true…", "async: job_id llega…", `outputContracts.test.ts` > "e2e: STUB no pasa a isError", "e2e: {error} embebido…", "e2e: ok:false devuelve isError" | CUMPLE (en modo `off` no hay `structuredContent`, por diseño del interruptor) |
| MTR-03 tests reescritos | `registerTools.test.ts` sobre `registerTool` | "readOnlyHint según las listas"; `packageJson.test.ts` > "toda *.test.ts … figura en scripts.test" | CUMPLE |
| MTR-04 compatibilidad | `content[0].text` pretty-printed | `outputContracts.test.ts` > "e2e: content[0].text es el envelope pretty-printed (MTR-04)"; `registerTools.test.ts` > "registro determinista…", "index.ts y httpServer.ts siguen llamando registerTools(server)" | CUMPLE |

#### tool-catalog (TCT)

| Req | Implementación | Tests | Estado |
|---|---|---|---|
| TCT-01 `ToolInfo.outputSchema` | `server/src/tools.ts:44` (solo objeto plano; R-28 `McpTool.outputSchema?: unknown`) | `tools.test.ts` > "toToolInfo: copia outputSchema si es objeto plano", "MCP viejo sin outputSchema no trae la clave", "outputSchema no plano se ignora" | CUMPLE |
| TCT-02 `parseToolResult` | `tools.ts:56-68` | `tools.test.ts` > "prefiere structuredContent sobre el texto", "isError fuerza ok:false con structuredContent", "structuredContent sin ok cae al texto", "structuredContent array se ignora", "respuesta vacía es error" + los 5 previos | CUMPLE |
| TCT-03 MCP sin contratos | `app.ts` `/api/tools` sin cambios | `app.test.ts` > "GET /api/tools con MCP viejo (sin outputSchema) no expone la clave" y el caso con `x-rows`; `mcpGateway.integration.test.ts` > "integración: outputSchema con x-rows visible y callTool ok (TCT-03)", "L3-26: los row sets del MCP real coinciden con la spec" | CUMPLE |
| TCT-04 piso SDK Dashboard | `package.json` `^1.31.0` | `server/src/packageFloor.test.ts` | CUMPLE |
| TCT-05 caché/dedupe | `server/src/toolService.ts:72-91` | `toolService.test.ts` > "caché: segunda llamada idéntica…", "expira el TTL a los 31 s", "args distintos no comparten", "el orden de claves no importa", "las escrituras no se ejecutan ni se cachean", "dedupe en vuelo…", "ok:false no se cachea", "TTL 0 desactiva la caché pero conserva el dedupe", "readCacheMax evicta la más antigua", 5 de invalidación | CUMPLE (clave `${name}:${hashArgs}` ≡ stableStringify, R-21) |
| TCT-06 `roundedRange` | `web/src/lib/widgets.ts:27` (usado por `resolveRange`) | `widgets.test.ts` > "roundedRange: misma hora produce el mismo rango", "roundedRange: en punto exacto to = now", "lastDays devuelve un rango ISO…" (intacto) | CUMPLE |

#### board-persistence (BRD)

| Req | Implementación | Tests | Estado |
|---|---|---|---|
| BRD-01 validación/límites | `server/src/boardSchema.ts`, `boardLimits.ts` (`"args no puede incluir from/to: el rango lo define el widget"`, `alias duplicado: a`) | `boardSchema.test.ts` > "args no puede incluir from/to", "widget con 7 fuentes falla en sources", "alias duplicado", '"*" solo se puede usar con agg "count"', "args que supera el máximo…", "rowSet: solo rutas data[.clave]", "chart inválido y 51 widgets", "name hace trim y vacío falla"; `boardsRoutes.test.ts` > "POST crea con ejemplo completo → 201 y asigna id de widget" | CUMPLE (el esquema acepta además `range.kind:"absolute"`, no previsto por la spec) |
| BRD-02 interfaz + memoria | `boardStore.ts:28-71` | `boardStore.test.ts` > "crear y leer", "update sube versión…", "conflicto de versión no cambia el almacenado", "not_found y remove", "ids de widget…", "límite de 100 tableros", "list ordena por updatedAt desc y name asc", "las lecturas devuelven copias" | CUMPLE |
| BRD-03 archivo atómico | `boardStore.ts:84-93,115-127` (R-51: 5 intentos, esperas 20/40/80/160) | "escritura atómica: .bak con el contenido anterior y sin tmp", "fallo en rename conserva el archivo previo y no avanza el estado", "reintentos: EPERM dos veces y luego éxito", "reintentos: EBUSY siempre rechaza tras 5 intentos", "persiste entre reinicios", "dir inexistente se crea recursivamente al escribir", "JSON con indentación de 2 espacios" | CUMPLE (la espera 320 ms de la spec NO existe: R-51) |
| BRD-04 arranque corrupto | `boardStore.ts:96-114` (línea de log literal) | "archivo ausente arranca vacío sin crear archivo", "JSON truncado se aparta con una línea de log", "esquema inválido o versión futura se apartan", "si el rename de apartado falla con EIO, rechaza" | CUMPLE |
| BRD-05 mutex | `boardStore.ts:18-25` | "Mutex: una tarea que rechaza no rompe la cola", "la cola sobrevive a un fallo", "concurrencia: uno gana (version 2) y el otro da conflicto", "las lecturas no esperan al mutex" | CUMPLE |
| BRD-06 rutas | `server/src/app.ts:58-131` (401, 503, 413, 400 `<path>: <msg>`, 404 `board_not_found`, 409 `version_conflict`/`limit_reached` "Máximo 100 tableros", 500 `storage_error` "No se pudo guardar el tablero") | `boardsRoutes.test.ts` (22 tests: "las 5 rutas exigen token", "POST name vacío → 400…", "POST JSON inválido → 400", "POST tool de escritura → 400", "POST tool desconocida o catálogo caído → 201", "POST body demasiado grande → 413", "POST 101.º tablero → 409 limit_reached", "sin boards → 503…", "store que falla → 500 storage_error sin filtrar rutas", "PUT con versión vieja → 409 y no cambia", "DELETE borra sin versión y 404…") | CUMPLE |
| BRD-07 `dataDir` | `config.ts:41`, `index.ts:14-15`, `.gitignore`, `env.example:20-21`, `README.md:36-43` | `config.test.ts` > "dataDir por defecto y con trim"; `gitignore.test.ts` | CUMPLE |
| BRD-08 solo configuración | formato = solo config; `argsSchema` | `boardsRoutes.test.ts` > "POST args demasiado grandes → 400 y message contiene args" | CUMPLE |

#### widget-data-pipeline (WDP)

| Req | Implementación | Tests | Estado |
|---|---|---|---|
| WDP-01 `extractRowSets` | `web/src/lib/rowSets.ts` | `rowSets.test.ts` > "array items…", "anyOf con null…", "opaco y undefined → []", "columna anidada con path punteado", "array dentro de la fila no es columna ni row set", "mapa con clave de tiempo", "mapa de escalares usa 'valor'…", "record con mapas anidados…", "id duplicado lanza", "profundidad > 6…" | CUMPLE |
| WDP-02 contrato/flags/aggs | `rowSets.ts` | "contractState", "allowedAggs", "extractPartialFlags con polaridades y orden", "extractPartialFlags en arrays usa []", "readRequiresOneOf" | CUMPLE |
| WDP-03 `flattenRows`/unpivot | `flatten.ts` | `flatten.test.ts` > "mapa por_dia desordenado…", "array con objeto anidado…", "null se preserva", "mapa de escalares…", "nodo faltante / vacío / equivocado → []", "record…", "numericString convierte montos string y null", "unpivotRows despivota un record" | CUMPLE |
| WDP-04 `bucketTime` | `timeBuckets.ts` | `timeBuckets.test.ts` > "bucketTime usa el reloj local del string…", "semana usa el lunes", "hour requiere hora", "inválidos → null", "grainRank e isFinerThan", "formatBucket" | CUMPLE |
| WDP-05 agregación | `aggregate.ts` (R-49) | `aggregate.test.ts` (9 tests: nulos ignorados, todo nulo → null, count_distinct, resolveAgg, agrupar y descartar, `*`) | CUMPLE |
| WDP-06 `outerJoin` | `join.ts` (R-32) | `join.test.ts` (17 tests: 3 fuentes con huecos, relleno, rango enorme, orden por total desc, source_no_dimension, no_overlap, tz_mismatch, partial_sample, mixed_units, approx_agg, orden warn/info) | CUMPLE |
| WDP-07 parcialidad/clasificación | `partial.ts` | `partial.test.ts` > "detectPartial: flag simple y polaridad invertida", "arrays con [] y next_cursor", "detectPartialByName", "classifyResult" | CUMPLE |
| WDP-08 `chartModel`/`formatByUnit` | `chartModel.ts`, `format.ts` (R-37) | `chartModel.test.ts` (línea con huecos, dos unidades, seriesKey, torta con Otros, torta ignora null/0, tabla recortada, vacío); `format.test.ts` > "formatByUnit" (`15%`, `2.5 s`, `—`, `$1.5 M`) | CUMPLE |
| WDP-09 `runWidget` | `web/src/lib/runWidget.ts` (R-36 re-bucketiza todo al grano más grueso en vez de excluir la fuente) | `runWidget.test.ts` (28 tests: "callTool que lanza no rompe el widget", "STUB…", "una fuente falla y la otra dibuja", "rango y args", "fuente obsoleta no llama a callTool", "despivotar funnel…", "grano más fino que la fuente: re-bucketiza y avisa", "cruce de 3 fuentes con una parcial y una UTC") | CUMPLE |
| WDP-10 `validateWidget` | `validateWidget.ts` | `validateWidget.test.ts` (widget válido, "sum sobre tasa…", "tool de escritura", "tool ausente → obsolete", "requires-one-of" con `Falta indicar: session_id o phone`, "PII como dimensión solo avisa", "0 fuentes, 7 fuentes y alias repetido") | CUMPLE |
| WDP-11 concurrencia | `concurrency.ts` (`mapWithLimit` + `createLimiter` global) | `concurrency.test.ts` (10 tests, incl. limitador compartido entre tandas) | CUMPLE |
| WDP-12 `SLA_BREACHED` | `widgetViews.ts:46` | `widgetViews.test.ts` > "SLA_BREACHED se muestra como Vencido" (+ En tiempo / En riesgo intactos) | CUMPLE |

#### widget-builder-ui (WBU)

| Req | Implementación | Tests | Estado |
|---|---|---|---|
| WBU-01 Recharts/Vite | `package.json` `~2.15.4`, `vite.config.ts`, `BoardWidgetCard.tsx:11,52` (`lazy` + `Suspense` "Cargando gráfico…") | `viteConfig.test.ts` (2 tests) | PARCIAL: configuración verificada; "sin pantalla en blanco / Outdated Optimize Dep" es manual (pendiente) |
| WBU-02 sub-vista aditiva | `DataView.tsx:91-125` (tablist, `anepsa-data-sub`), `App.tsx:94-95` (`active={tab === "data"}`) | `dataSub.test.ts` (2), `chartMount.test.ts` (3) | PARCIAL: lógica pura con test; el render y "los 14 widgets sin cambios" solo por lectura y e2e (h) sin ejecutar |
| WBU-03 `boardsApi`/`callToolForWidget` | `web/src/lib/api.ts:72-82` | `api.test.ts` > "callToolForWidget devuelve el result en ok", "202 → mensaje de aprobación", "404/502 → error del ApiError", "con fetch que rechaza no lanza", "boardsApi.update lanza ApiError con el body del 409", "boardsApi.remove … id codificado y sin query" | CUMPLE |
| WBU-04 lista y CRUD | `BoardsView.tsx:53-134,150-194` (textos literales verificados por lectura) | ninguno (sin tests de componentes); e2e (a)(c) no ejecutado | NO VERIFICABLE |
| WBU-05 conflicto 409 | `BoardsView.tsx:196-202`, `lib/boardSaver.ts` | `boardSaver.test.ts` (15 tests: conflicto con borrador, sobrescribir, useServer, errores) | PARCIAL: la lógica está probada; banner y los 2 botones solo por lectura/e2e (d) sin ejecutar |
| WBU-06 `SourcePicker` | `lib/sourcePicker.ts`, `SourcePicker.tsx:31-38` | `sourcePicker.test.ts` > "tool con contrato queda disponible…", "opaca y MCP viejo quedan no disponibles", "una tool nueva con contrato aparece sola", "las escrituras nunca están disponibles" | PARCIAL: agrupación testeada; `<details>` y `.note` de catálogo viejo por lectura |
| WBU-07 editor/`widgetDraft` | `lib/widgetDraft.ts`, `WidgetEditor.tsx`, `SourceEditor.tsx` | `widgetDraft.test.ts` (10 tests: alias, `addSource` máx., `setMeasure`, `*`, `defaultKeyFor`, `isSaveable`) | PARCIAL: funciones puras CUMPLEN; el editor en UI no tiene test. Divergencia: el editor EXCLUYE columnas `pii` como llave (`WidgetEditor.tsx:38-39`) en vez de ofrecerlas con aviso (decisión Q-01) |
| WBU-08 ejecución perezosa/anti-carrera | `BoardsView.tsx:17,88-110` (`createLimiter(2)` global + `RunRegistry`) | `runRegistry.test.ts`, `concurrency.test.ts` > "createLimiter: dos tandas concurrentes…", `boardLayout`/`runWidget` | PARCIAL: tope global y descarte de respuestas viejas con test; el efecto con `active` y el aviso de obsoleto (`BoardWidgetCard.tsx:46`) solo por lectura |
| WBU-09 `ChartView` | `ChartView.tsx`, `chartMount.ts`, `styles.css` | `chartMount.test.ts` (3), `stylesPalette.test.ts` (3), `chartModel.test.ts` | NO VERIFICABLE: el render Recharts (huecos sin línea, eje derecho, tabla con "—", modo oscuro) no tiene test; se verificó por lectura (`connectNulls={false}`, `yAxisId="right"`, `formatByUnit`) |
| WBU-10 avisos/fuentes degradadas | `BoardWidgetCard.tsx:57-68`, `lib/warnings.ts` (`extraRunWarnings`), `sourcePicker.ts:20` (`sourceChip`) | `warnings.test.ts` (7), `sourcePicker.test.ts` > "sourceChip" | PARCIAL: corrige el ALTO-01 de la revisión; la selección de avisos está testeada, la tarjeta no |
| WBU-11 layout y orden | `lib/boardLayout.ts`, `cardClass` | `boardLayout.test.ts` > "sortedWidgets ordena por order estable", "moveWidget intercambia órdenes", "nextOrder y cardClass", "moveWidget con order duplicados…" | CUMPLE |
| WBU-12 aceptación manual | n/a | `e2e/boards.spec.ts` (7 tests, sin ejecutar) | NO VERIFICABLE: requiere confirmación de Thomas (L5-15 abierta) |

**Conteo por estado (53 requisitos)**: CUMPLE 42 · PARCIAL 8 · NO VERIFICABLE 3 · NO CUMPLE 0.
- PARCIAL: MOC-10, WBU-01, WBU-02, WBU-05, WBU-06, WBU-07, WBU-08, WBU-10.
- NO VERIFICABLE: WBU-04, WBU-09, WBU-12.

Escenarios Given/When/Then: todos los de MOC/MTR/TCT/BRD/WDP tienen test con nombre equivalente que pasa. Los textos literales observables comparados con el código: códigos HTTP (401/400/404/409/413/500/503), mensajes de BRD-06 y BRD-01, línea de log de BRD-04, los avisos de WDP-06/WDP-09 (`source_no_dimension`, `partial_sample`, `no_overlap`, `tz_mismatch`, `mixed_units`, `approx_agg`, `source_failed/stub/empty`, `finer_than_source`, `non_additive_agg`, `dropped_no_key`, `utc_bucket_shift`, `bucket_span_too_large`, `truncated_keys`, `others_grouped`, `pie_first_series_only`) y los textos de UI de WBU-04/05/08. Los 18 códigos de `WarningCode` existen en `join.ts`; `pii_dimension` se emite desde `validateWidget` (no desde el cruce).

---

### Correctness (Static — Structural Evidence)

| Área | Estado | Notas |
|---|---|---|
| Contratos y registro MCP (L0-L1) | ✅ Implementado | `registerTool` + `structuredContent` + 72 opacas XOR contratadas; 82 lecturas |
| Catálogo/caché del servidor (L2, L4-09/10) | ✅ Implementado | TTL medido al resolver; evicción por tamaño segura ante entradas nuevas |
| Persistencia (L4) | ✅ Implementado | Mutex, tmp→.bak→rename con reintentos, corrupto apartado, 413 medido en bytes |
| Pipeline puro (L3) | ✅ Implementado | `null` nunca 0; tasas no se suman; avisos con textos de contrato |
| UI (L5) | ⚠️ Implementado, verificado solo por lectura | Sin tests de componentes por diseño; e2e sin ejecutar |
| L6 contratos | ⚠️ Parcial en `main` | 3 contratos prioritarios solo en rama no mergeada |

Revalidación de la CODE-REVIEW contra el código actual (HEAD `adec735`):
- ALTO-01: ✅ corregido (`BoardWidgetCard.tsx:57` renderiza `extraRunWarnings(run)`; `warnings.test.ts`).
- MED-01: ✅ corregido (`shouldMountChart`, `chartMount.test.ts`).
- MED-04: ✅ corregido (`createLimiter` compartido, `BoardsView.tsx:17`).
- BAJO-01/02/03/08: ✅ corregidos (tests de `humanizeKey`, `uniqueSeriesKey`, `moveWidget` con `order` duplicados, `api.test.ts` catálogo viejo).
- MED-02 (un tablero inválido aparta todo `boards.json`), BAJO-04, -05, -06, -07, -10: siguen abiertos en el código (verificado por lectura de `boardStore.ts`, `DataView.tsx:102-122`, `app.ts:64-69`, `BoardsView.tsx:79-86`).
- MED-03 (offset `Z`): sigue sin confirmar; ningún campo de tiempo de `live-shapes.md` ni `live-shapes-2.md` trae `Z` (solo offsets `-06:00`).

---

### Coherence (Design)

| Decisión | ¿Seguida? | Notas |
|---|---|---|
| La spec manda en lo observable, el diseño en lo interno (§2 de `tasks.md`) | ✅ Sí | R-01…R-51 reflejadas en el código |
| R-36 re-bucketizar al grano más grueso | ✅ Sí | `runWidget.ts:60-67`; difiere de la spec WDP-09 literal (decisión de Thomas) |
| R-37 torta no aditiva sin "Otros" | ✅ Sí | test "R-37: torta no aditiva…" |
| R-51 5 intentos / 4 esperas | ✅ Sí | `withRetry` |
| Layout plano (R-29) | ✅ Sí | |
| `ChartView({model})` sin `active` (R-38) | ✅ Sí | el padre decide el montaje con `shouldMountChart` |
| Q-01 editor no ofrece `pii` como llave | ⚠️ Desvío documentado | contradice WBU-07 literal |
| Cambios fuera de la spec | ⚠️ Desvío | rango `absolute`, `title` de tools, etiquetas amigables, `sourceArgs`, interruptor `MCP_OUTPUT_SCHEMAS`, `uniqueSeriesKey`, `createLimiter`: no figuran en las specs |

---

### Issues Found

**CRITICAL** (must fix before archive): Ninguno.

**WARNING** (should fix):
1. **W-01** `tasks.md`: L5-15 y L6-01 sin marcar, 4 ítems de checklist/DoD abiertos (§2705, §2851, §2933, §2937). L6-01 parece hecha (`live-shapes-2.md`) pero no registrada; no consta el permiso explícito de Thomas.
2. **W-02** MOC-10: `handoffs_stats`, `handoffs_sentiment_trend` y `followups_list` siguen opacas en `main`; su contrato está solo en `feat/contracts-observed` (`cdf3ea3`). Hasta mergear, el constructor las muestra como "No disponibles". Los títulos (`feat/dashboard-contracts`) tampoco están en `main`.
3. **W-03** WBU-04/05/06/08/10: la UI no tiene tests de componentes; el cumplimiento se verificó solo leyendo código. El e2e Playwright (7 tests) existe pero no se corrió.
4. **W-04** MED-02 abierto: un solo tablero inválido (p. ej. tras un rollback a una versión anterior a `range.absolute`) manda todo `boards.json` a `boards.corrupt-*` y el servidor arranca vacío; el README no avisa del riesgo de rollback.
5. **W-05** Abiertos de la CODE-REVIEW: BAJO-10 (404 por tablero borrado deja el `BoardSaver` cargado con el tablero muerto), BAJO-04 (`BoardsView` se desmonta al ir a "Widgets fijos" y se pierde el borrador), BAJO-07 (el cuerpo se lee entero antes de medirlo), BAJO-05/06 (sin `fsync`, sin reintento en la lectura inicial).
6. **W-06** Las specs ya no describen el comportamiento real (ver sección 6): si se archivan sin corregir, la spec principal queda mintiendo en MTR-01, TCT-01, BRD-03, WBU-07, WDP-09, etc.

**SUGGESTION** (nice to have):
1. **S-01** Strict TDD: el historial tiene commits `feat(...)` que mezclan test e implementación; no hay forma de comprobar RED-first. No bloquea.
2. **S-02** `BoardsView.tsx:107-110`: cada guardado (sube `board.version`) relanza todos los widgets; la caché de 30 s lo atenúa. Considerar re-ejecutar solo el widget editado.
3. **S-03** WBU-08: las ejecuciones ya encoladas en el limitador continúan aunque el usuario cambie de pestaña (`active=false`); es menor, pero la spec dice "no se dispara ninguna llamada".
4. **S-04** BRD-01: el servidor acepta ids de widget enviados por el cliente en `POST` (necesario para `PUT`); la spec dice "nunca por el cliente en POST". Aclarar el texto.
5. **S-05** MED-03/BAJO-09 (offset `Z` y días parciales en rangos relativos): decidir y documentar, o emitir aviso.

---

### Verdict
**PASS WITH WARNINGS**

Sin críticos: 520 + 135 + 134 tests verdes, typecheck limpio en los tres repos, y los 53 requisitos tienen implementación; 42 con evidencia completa por tests y 11 con la parte de UI o de merge pendiente. Los warnings son bookkeeping de tareas, contratos prioritarios sin mergear en `main`, UI sin pruebas automáticas y specs desactualizadas respecto del código.

---

### Pendiente de validación humana (no se dio por bueno)

1. **L5-15 / WBU-12**: checklist (a)-(l) con Thomas en `npm run dev:web` contra MCP/mock: crear tablero, widget de ≥3 fuentes por día y otro por dimensión en <2 min, persistencia tras recargar y desde otro navegador con el mismo token, 409 con dos pestañas, STUB/opacas no seleccionables, una fuente que falla no rompe el resto, cambio de pestañas Datos ↔ Chat sin 0×0 ni pantalla en blanco, 14 widgets fijos sin regresión.
2. **WBU-01**: ausencia de "Outdated Optimize Dep" / pantalla en blanco al abrir el primer gráfico.
3. **WBU-09**: render real de Recharts: línea sin cruzar huecos `null`, eje derecho, leyenda, tabla con "—", torta.
4. **Modo oscuro** (`prefers-color-scheme: dark`): paleta `--series-1..8` oscura (solo hay test del CSS, no de pantalla) y legibilidad de controles.
5. **Q-04**: confirmar que `var(--series-N)` en atributos SVG de Recharts pinta; si no, activar `useSeriesPalette`.
6. **Producción / n8n**: ningún test llamó a `mcpbot.anepsa.com.mx`; las formas reales dependen de `live-shapes*.md` (30/10 incluido). Pendiente confirmar contra producción: MED-03 (offset `Z` en campos de tiempo), `periodo` de `handoffs_sentiment_trend` (formato/huso sin confirmar) y la clave de `items` según `group_by` en `handoffs_stats`.
7. **Despliegue**: `DASHBOARD_DATA_DIR` como volumen persistente en producción; comportamiento de `rename` con antivirus/indexador en Windows real.
8. **e2e Playwright** (`e2e/boards.spec.ts`): ejecutarlo con servidores levantados.
9. **L6-01**: confirmar que el sondeo del 2026-10-30 tuvo permiso explícito de Thomas.
10. Merge de `feat/contracts-observed` y `feat/dashboard-contracts` a `main` del MCP (decide Thomas: el push a `main` deploya).

---

### Correcciones a las specs para el archivado (SOLO listadas, no aplicadas)

**mcp-tool-registration**
- MTR-01: el escenario "tool sin params" usa `conversations.sessions.active`, que SÍ tiene params (`hours`); usar `crm__owners_list` (R-19). Documentar `title` y el interruptor `MCP_OUTPUT_SCHEMAS=off` (omite `outputSchema`; MTR-01 dice "SIEMPRE"). Revisar el ejemplo con `sessions_active` y "95 en total" (≥95).
- MTR-02: "MISMO objeto que se serializó" → `JSON.parse(text)` (R-14); en modo `off` no hay `structuredContent`.
- MTR-03/firma: `registerTools(server, call = callN8n)` (R-15).

**tool-catalog**
- Encabezado: dice "L2 (TCT-01..04) y L4 (TCT-05..06)"; TCT-06 va en L3 (R-48 y su propia matriz).
- TCT-01: `McpTool.outputSchema` es `unknown` (R-28) y `ToolInfo` ganó `title?`.
- TCT-05: clave `${name}:${hashArgs(args)}` en vez de `stableStringify` (R-21); invalidación de la caché tras una escritura aprobada (no está en la spec).

**board-persistence**
- BRD-03: "5 intentos con esperas 20, 40, 80, 160, 320" es imposible; son 5 intentos y 4 esperas `[20,40,80,160]` (R-51). El `copyFile` al `.bak` también reintenta.
- BRD-01/modelo: `range` admite `{kind:"absolute", from, to}` (máx. 90 días, mensajes en español); ids de widget opcionales y aceptados del cliente en `PUT`.
- BRD-06: la validación de tools consulta el catálogo una sola vez por request.
- BRD-04: documentar el riesgo MED-02 (rollback) o cambiar el comportamiento a validación por tablero.

**mcp-output-contracts**
- MOC-01: helpers planos, `R-05` (`x-additive`/`x-agg-default`/`x-tz` solo si se pasan), `R-06` (`.nullable().meta().optional()`), `R-09` (`x-contract` no se emite).
- MOC-05: `session_id` lleva `x-pii:true` (R-12); `x-rows` sin `kind` (R-03); sin row sets anidados (R-07); `por_dia` y otras ids según R-08; `x-partial-when` solo cuando no es `true` (R-04).
- MOC-06: `OPAQUE_TOOLS` `Record<string,string>` con motivos `STUB:`/`TXT:`/`forma no observada` (R-10); tablas en `contracts/index.ts` (R-11); 82 lecturas / 72 opacas (R-13).
- MOC-10: registrar que `handoffs_stats`, `sentiment_trend` y `followups_list` se contrataron con la forma observada del 30/10 (si se mergea la rama).

**widget-data-pipeline**
- WDP-05: "count = no nulos" contradice el escenario `[10,null,20,"x",undefined]` → 2; fijar la regla de `aggregateValues` (números finitos) y la de `aggregateRows` (no nulos) (R-49/Q-08).
- WDP-06: orden, 3.ª unidad al eje derecho, `no_overlap` por intersección de todas (R-32); `uniqueSeriesKey` (sufijo ante colisión de `seriesKey`).
- WDP-08: torta con medida no aditiva no suma "Otros" y emite `truncated_keys` (R-37).
- WDP-09: `finer_than_source` ya no excluye la fuente: re-bucketiza todo al grano más grueso (R-36); rango `absolute`; `pruneEmptyArgs` sobre los args.
- WDP-10: `pie_needs_dimension` se emite cuando `chart:"pie"` y `key.kind==="time"` (Q-05); `pii_dimension` es warning (R-39).
- WDP-11: agregar `createLimiter` (limitador global compartido).
- WDP-04/R-35: aclarar que se ignora también el offset `Z` (y decidir MED-03).

**widget-builder-ui**
- WBU-07: las columnas `pii` NO se ofrecen como llave en el editor (Q-01 / BAJO-11); el aviso `pii_dimension` solo aplica a tableros creados por API. Es el caso "columnas `pii` como llave más estricto que WBU-07".
- WBU-08: tope de 2 widgets mediante limitador GLOBAL (`createLimiter`), no `mapWithLimit` por llamada; `callToolForWidget` recibe `{catalogStale}` y responde otro mensaje con catálogo viejo.
- WBU-09/WBU-02: el montaje condicionado lo hace `BoardWidgetCard` con `shouldMountChart` (no `ChartView`); documentar que `BoardsView` recibe `active` y que los avisos de ejecución los muestra la tarjeta (`extraRunWarnings`).
- WBU-10: texto exacto de los chips (`falló`, `todavía no implementada`, `sin filas`, `devolvió un error`, `obsoleta`).
- WBU-12: la spec lista (a)-(i); `tasks.md` L5-15 agrega (j) modo oscuro, (k) huecos `null`, (l) avisos visibles.
- Agregar capacidades no especificadas: rango personalizado, nombres legibles de tools (`title`/`toolLabels`), ayudas de campo.
- R-46: nombres de sub-pestañas y clases CSS reales.
