# HANDOFF para DeepSeek — implementar `widget-builder`

> Pegá **todo este documento** como primer mensaje a DeepSeek (modelo sin contexto de la conversación previa, sin límite de tokens). Después seguí lote por lote con la **plantilla corta** del final (sección 9).
> Documento autocontenido. Fecha: 2026-10-04. Autor del plan: Claude (orquestador SDD) con decisiones de Thomas.

---

## 1. Objetivo del cambio (10 líneas)

1. La PM quiere que, dentro de la vista **Datos** del Dashboard, el equipo arme **sus propios gráficos** (barras, líneas, torta, tabla) que **persisten** y se **comparten**.
2. El cruce no es "tool × tiempo" sino **TOOL × TOOL × … × llave** (N fuentes), uniendo por una llave: **tiempo** (grano hora/día/semana) u otra **dimensión**; se acepta que haya combinaciones sin sentido.
3. Para no adivinar la forma de los datos, **cada tool del MCP declara un `outputSchema`** (zod/v4 + anotaciones `x-*`) y devuelve `structuredContent` (el mismo envelope `{ok,data,error?,trace_id,took_ms?,job_id?}` que ya viaja en `content[0].text`).
4. El **Dashboard** lee esas anotaciones y corre un **pipeline puro** en el navegador: extraer row sets → aplanar → bucketizar tiempo → agregar → **full outer join N-ario** → modelo de gráfico.
5. Los huecos son `null` (**nunca 0**); las tasas/percentiles **nunca se suman**; hay avisos explícitos (muestra parcial, husos distintos, sin coincidencias, etc.).
6. Los tableros son **compartidos** (un único `DASHBOARD_TOKEN`) y viven en un `boards.json` del servidor con escritura atómica, `version` por tablero y **409** ante conflicto.
7. Tools STUB/sin contrato **no** son seleccionables; una fuente que falla no rompe el resto del widget.
8. Gráficos con **Recharts 2.15.x**; UI como sub-vista "Mis tableros" dentro de Datos; los 14 widgets existentes **no se tocan**.
9. Entrega en **lotes L0–L6** (89 tareas) con **Strict TDD**; el MCP va en una rama dedicada porque **un push a `main` del MCP deploya a producción**.
10. Vos implementás; **Claude revisa** al final de cada lote; **Thomas** decide los merges.

---

## 2. Repos y rutas

| Alias | Ruta | Rama de trabajo |
|---|---|---|
| **MCP** | `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP` | `feat/output-contracts` — **NUNCA `main`** (deploya a producción) |
| **DASH** | `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP` | `feat/widget-builder` — nunca `main` |
| Documentos | `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP\openspec\changes\widget-builder\` | (no se versionan: `openspec/` está untracked a propósito) |

Stack: TypeScript strict, ESM. MCP: `module/moduleResolution NodeNext` (imports `./x.js`), `rootDir:"src"`, zod v3 en `opsCatalog.ts` y **zod/v4 en los contratos**. DASH: `module ESNext`, `moduleResolution Bundler`, `jsx react-jsx`; server con imports `./x.js`, web con imports **sin** extensión; React 18, Vite 6, Hono. Tests: `node:test` + `node:assert/strict` vía `tsx --test`. Comandos: `npm test`, `npm run typecheck` (en la raíz de cada repo).

---

## 3. Reglas innegociables

1. **Nunca compilar/buildear**: prohibido `npm run build`, `tsc` que emita, `vite build`. La verificación es `npm test` + `npm run typecheck` (y la verificación manual de Thomas en L5).
2. **No leer ni escribir `.env`** (en ningún repo). No imprimir ni guardar secretos, keys ni tokens. Sin datos personales en fixtures/logs/commits: teléfonos `"+520000000001"`, sesiones `"sesion-0001"`, nombres `"Asesor A"`.
3. **No tocar `main` del MCP** ni hacer `push`/merge sin orden explícita de Thomas.
4. **Strict TDD**: test rojo (verlo fallar por la razón correcta) → verde (código mínimo) → refactor. Nunca implementar antes del test.
5. **Commits**: conventional commits (`feat(mcp): …`, `test(web): …`, `fix(server): …`), **sin** `Co-Authored-By` ni ninguna atribución de IA. Un commit por tarea (o por par A/B de una misma tarea lógica).
6. **No llamar a producción** (n8n / `mcpbot.anepsa.com.mx`) sin permiso explícito de Thomas **en el chat**, y aun con permiso **no manejes la key**: pedí a Thomas la salida (solo estructura, nunca valores). Solo la tarea **L6-01** lo prevé.
7. **No modificar** `src/opsCatalog.ts` (zod v3), `src/index.ts`, `src/httpServer.ts` del MCP ni los 14 widgets existentes del Dashboard (`WidgetBody`, `dataShape`, `WIDGETS`, `toView` salvo la línea `SLA_BREACHED`).
8. **PARAR y reportar** (sin improvisar) si: (a) un **test trazador falla** (L0-03 u otro marcado "trazador"); (b) hay una **contradicción en la documentación** que la sección 2 de `tasks.md` (Reconciliaciones) no resuelve; (c) un paso exige permiso del usuario; (d) un test de otra área (ajena a tu tarea) está rojo en la línea base.
9. Si te falta información: **preguntá y esperá**; no asumas respuestas.
10. Preferencia de Thomas: usá las herramientas dedicadas de lectura/búsqueda de archivos antes que `cat`/`grep`/`find`/`sed`/`ls`.

---

## 4. Orden de lectura (obligatorio, completos, en este orden)

Todos en `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP\openspec\changes\widget-builder\`:

1. **`tasks.md`** — tu plan de trabajo. Leé **entera** la cabecera, la **sección 1 (Convenciones)**, la **sección 2 (Reconciliaciones R-xx)** y la **sección 3 (Preguntas abiertas)** antes de tocar nada. **Si `design.md` y `tasks.md` difieren, manda `tasks.md` (sección 2).** Las preguntas Q-01…Q-09 de la sección 3 ya están **cerradas: Thomas aprobó los defaults el 2026-10-05** (implementalos tal cual, sin volver a preguntar).
2. `proposal.md` — qué y por qué; decisiones firmes D1–D9; lotes.
3. `specs/mcp-output-contracts/spec.md`, `specs/mcp-tool-registration/spec.md` (MCP).
4. `specs/tool-catalog/spec.md`, `specs/board-persistence/spec.md` (DASH server).
5. `specs/widget-data-pipeline/spec.md`, `specs/widget-builder-ui/spec.md` (DASH web).
6. `design.md` — el CÓMO (código de referencia). Es muy largo: leelo **por sección** al empezar cada lote (§2 MCP, §3 server, §4 web, §6 tests, §7 errores/bordes, §8 orden).
7. `live-shapes.md` — formas reales de las tools (sondeo 2026-10-02, solo estructura).
8. `exploration.md` — contexto y riesgos (leer §0 y §6 al menos).

**Regla de precedencia**: la **SPEC** manda en lo **observable** (códigos HTTP, mensajes de error, claves JSON, anotaciones `x-*`, textos de avisos, firmas de funciones que la spec ejercita); el **DISEÑO** manda en la implementación **interna**. Las diferencias entre ambos ya están listadas y resueltas en `tasks.md §2`: **esa tabla es la verdad**.

---

## 5. Flujo de trabajo por tarea

1. **Leer la tarea** completa en `tasks.md` (ID, archivos, requisitos que cubre, RED, GREEN, aceptación, gotchas) y las secciones de `design.md`/specs que cita.
2. **Leer los archivos existentes** que vas a tocar (nunca editar a ciegas).
3. **RED**: escribí el/los test(s) de la tarea. Corrélos (`npx tsx --test <archivo>`) y **confirmá que fallan por la razón correcta** (no por un typo de import).
4. **GREEN**: implementá lo mínimo para pasarlos. **REFACTOR** si hace falta (sin cambiar comportamiento).
5. **Checkpoint**: `npm test` **y** `npm run typecheck` en el repo tocado → **ambos verdes**. (En el MCP, si creaste un `*.test.ts`, agregalo a la línea `"test"` de `package.json`: el test guardián de L0-02 te avisa.)
6. **Marcar la tarea**: en `tasks.md` cambiá `#### [ ] ID` por `#### [x] ID`.
7. **Commit** (conventional, sin atribución de IA) con el mensaje sugerido por la tarea.
8. **Guardar progreso** (sección 7).
9. Pasar a la siguiente tarea **del mismo lote**. Al terminar el lote → **PARAR** (sección 6).

Ante un test rojo que no entendés: no lo "arregles" debilitando el test ni la spec; reportá.

---

## 6. Puntos de parada y reporte al terminar cada lote

Al terminar el **último** task de un lote **parás y esperás revisión humana/Claude**. No arranques el lote siguiente sin un "adelante" explícito.

**Formato del reporte (obligatorio):**

```
## Reporte lote Lk
### Archivos
- Creados: <rutas>
- Modificados: <rutas>
### Resultados
- MCP: npm test → <N tests, N pass, N fail> ; npm run typecheck → <ok / errores>
- DASH: npm test → <…> ; npm run typecheck → <…>
### Tareas
- Hechas [x]: <IDs>        - Pendientes/bloqueadas: <IDs + motivo>
### Desvíos
- <qué hiciste distinto a tasks.md/spec/design y por qué> (o "ninguno")
### Hallazgos / riesgos / preguntas
- <incluir cualquier contradicción de documentación y los Q-xx tocados>
### Checklist de revisión del lote (copiado de tasks.md, tildado)
- [x] …
```

Para L0 incluí además los `diagnostic` del trazador (composiciones A/B/C). Para L5, la confirmación de Thomas de la verificación manual (L5-15).

---

## 7. Guardar progreso

**Si tenés acceso a engram** (herramienta `mem_save`): al terminar **cada tarea** guardá con `project: "dashboard-mcp"` y `topic_key: "sdd/widget-builder/apply-progress"` (mismo topic para que se actualice, no se duplique). Contenido: `Lote/tarea actual`, `tareas [x]`, `último checkpoint (test/typecheck)`, `desvíos`, `próximos pasos`. También guardá (con otros topic_key) cualquier **bug** con su causa raíz o **gotcha** descubierto.
**Si NO tenés engram**: anotá lo mismo en `openspec/changes/widget-builder/progress.md` (crealo si no existe; es el único archivo `.md` extra permitido), una entrada fechada por tarea.
Al retomar en otra sesión: leé primero `tasks.md` (qué está `[x]`) y el último progreso guardado.

---

## 8. Glosario

| Término | Significado |
|---|---|
| **Envelope** | `{ ok, data?, error?, trace_id, took_ms?, job_id? }`: respuesta de toda tool; viaja en `content[0].text` (JSON) y ahora también en `structuredContent`. |
| **`outputSchema`** | JSON Schema (draft-07) de ese envelope, generado desde zod/v4, con anotaciones `x-*`. Lo expone `tools/list`. |
| **`x-role`** | Rol de una propiedad: `"time"`, `"dimension"` o `"measure"`. Sin `x-role` = columna informativa. |
| **`x-unit`** | Unidad de una medida: `count|pct|mxn|ms|s|h|score`. Cerrada. |
| **`x-agg-default` / `x-additive`** | Agregación sugerida / `false` = no se suma (tasa, promedio, percentil). Solo se emite `x-additive:false` (aditiva = ausente). |
| **`x-rows`** | `{id,label}` en un nodo array/mapa/record: marca un **row set** (conjunto de filas graficable). La ruta se **deriva** (`data.por_dia`); el tipo también (no hay `kind`). |
| **Row set** | Array (`data.items`), **mapa** (`por_dia`: clave→objeto/escalar) o **record** (`data` = una sola fila de escalares, ej. funnel). |
| **`x-key`** | En un mapa: `{name,"x-role","x-grain"?,"x-tz"?}` = nombre y rol de la **clave** del mapa. |
| **`x-value-name`** | Nombre de la columna valor de un mapa de escalares (default `valor`). |
| **`x-grain` / `x-tz`** | La fecha ya viene agrupada a `hour|day|week` / huso en que n8n bucketizó (`cdmx` default, `utc`). |
| **`x-pii`** | Dato personal: no es llave elegible; solo `count_distinct`; nunca se grafica ni se muestra. (`session_id` también, decisión de Thomas.) |
| **`x-flag:"partial"` + `x-partial-when`** | Hoja que indica **muestra parcial** (`true` por defecto; `false` = `pagina_completa`; `"non-null"` = `next_cursor`). |
| **`x-numeric-string`** | El valor llega como string numérico (ej. `amount`); el front lo convierte con `toNumber`. |
| **`x-requires-one-of`** | En la raíz: grupos de args "uno u otro" (`[["session_id","phone"]]`). |
| **`x-shape:"opaque"`** | Tool **sin contrato** de datos: el constructor la oculta/deshabilita. |
| **STUB** | Tool que n8n aún no implementó: `ok:true` con `data:{mensaje,params_recibidos,motivo_bloqueo}`. Debe **validar** y **no** ser `isError`. |
| **Contratada / opaca** | Con entrada en `OUTPUT_CONTRACTS` / en `OPAQUE_TOOLS` (con motivo) o escritura (opaca implícita). |
| **Llave (key)** | Columna por la que se unen las fuentes: `{kind:"time",grain}` o `{kind:"dimension",by}`. |
| **Full outer join** | Unión de **todas** las llaves de todas las fuentes; donde una fuente no tiene la llave → `null` (nunca 0). |
| **Bucket** | Llave de tiempo normalizada: `YYYY-MM-DDTHH` (hora), `YYYY-MM-DD` (día), lunes `YYYY-MM-DD` (semana); por reloj local del string (CDMX). |
| **`seriesKey`** | `${alias}__${path}` con puntos → `_` (Recharts interpreta `.` en `dataKey` como ruta anidada). |
| **Unpivot / despivotar** | Convertir un record de escalares en una fila por medida (`metrica`,`valor`,`unidad`) para graficar el funnel. |
| **Tablero / widget / fuente** | Tablero = lista de widgets; widget = gráfico configurado; fuente = una tool + row set + medidas (`sources[]`, máx. 6). |
| **`BoardStore`** | Persistencia de tableros (`boards.json`), con `version` por tablero, mutex y escritura atómica. |
| **409 / `version_conflict`** | `PUT` con `baseVersion` vieja: el servidor responde el tablero actual; el front no pierde el borrador. |
| **Trazador** | Test cuyo fallo invalida una hipótesis del diseño: **si falla, parar y reportar**. |
| **L0…L6** | Lotes de entrega (ver `tasks.md`). Punto de parada obligatorio al final de cada uno. |

---

## 9. Plantillas por lote (pegar una por vez)

> Reemplazá `Lk` por el lote. Todas incluyen las reglas esenciales para que cada mensaje sea autosuficiente.

### Plantilla genérica

```
Ejecutá el lote Lk del cambio widget-builder.

Documentos (en C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP\openspec\changes\widget-builder\): tasks.md (sección 1 Convenciones, sección 2 Reconciliaciones, tu lote Lk), specs/*/spec.md y design.md (solo las secciones que cita cada tarea), live-shapes.md.
Repos: MCP = C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP (rama feat/output-contracts, NUNCA main) · DASH = C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP (rama feat/widget-builder).

Reglas: Strict TDD (rojo→verde→refactor); nunca buildear; no leer/escribir .env; sin datos personales ni secretos; no llamar a producción sin permiso de Thomas; conventional commits SIN atribución de IA; si tasks.md §2 y design.md difieren, manda tasks.md; si un test trazador falla o hay una contradicción no resuelta → PARAR y reportar.

Flujo por tarea: leer tarea → RED → GREEN → `npm test` + `npm run typecheck` en el repo tocado → marcar [x] en tasks.md → commit → guardar progreso (mem_save topic_key sdd/widget-builder/apply-progress, project dashboard-mcp; o progress.md).
Al terminar el lote: PARAR y entregar el reporte (archivos, resultado de npm test y typecheck, desvíos, hallazgos, checklist del lote). No empieces el lote siguiente.
```

### Plantillas con el contexto específico de cada lote (agregar a la genérica)

- **L0** — `Lote L0 (MCP): L0-01 rama y línea base; L0-02 piso SDK ^1.30.0 + test guardián; L0-03 TRAZADOR zod/v4 .meta() con InMemoryTransport (si falla: DETENETE y reportá, sin workarounds); L0-04 conteo 82/81. Incluí en el reporte los diagnostic de las composiciones A/B/C.`
- **L1** — `Lote L1 (MCP, rama feat/output-contracts): helpers outputContracts.ts (funciones planas, x-key con "x-role", x-rows sin kind, x-partial-when, sin x-contract), 10 contratos (ids de row sets de la spec MOC-05; session_id con x-pii), OPAQUE_TOOLS de 72 entradas, registerTool + structuredContent, mock alineado, mock/fixtures.test.ts. Cada *.test.ts nuevo va a la línea "test" de package.json. Termina con L1-17 (DASH npm test contra la rama del MCP, solo lectura). NO mergear a main.`
- **L2** — `Lote L2 (DASH server): rama feat/widget-builder; SDK ^1.31.0; toToolInfo copia outputSchema solo si es objeto plano; parseToolResult prefiere structuredContent; tests viejos intactos.`
- **L3** — `Lote L3 (DASH): primero boardLimits.ts + boardSchema.ts (zod v3, sin node:*), luego el pipeline puro plano en web/src/lib (timeBuckets, aggregate, rowSets, flatten, partial, join, chartModel, formatByUnit, roundedRange, validateWidget, concurrency, runWidget, SLA_BREACHED) con los textos de avisos LITERALES de la spec; huecos siempre null; re-bucketizar todo al grano más grueso (R-36); test cruzado con el MCP real al final (L3-26).`
- **L4** — `Lote L4 (DASH server): BoardStore (memoria + archivo atómico, .bak, corrupto, mutex), rutas /api/boards* con los códigos de la spec (PUT body plano, DELETE sin ?version, 409 version_conflict/limit_reached, 413, 503, 500 storage_error), dataDir, caché de lecturas en ToolService (hashArgs, TTL 30 s, TTL 0 conserva dedupe). No leer .env.`
- **L5** — `Lote L5 (DASH web): Recharts ~2.15.4 + optimizeDeps, paleta --series-1..8 con los hex de la spec, boardsApi/callToolForWidget, lógica pura (widgetDraft, boardLayout, runRegistry, sourcePicker, dataSub) con tests, componentes finos (ChartView, SourcePicker, SourceEditor, WidgetEditor, BoardWidgetCard, BoardsView), sub-vista "Mis tableros". L5-15 es verificación manual de Thomas: esperá su confirmación en el chat; NO marques [x] sin ella. Nunca npm run build.`
- **L6** — `Lote L6 (MCP): empezá por L6-01 PIDIENDO PERMISO a Thomas (re-sondeo de estructura, sin valores; vos no manejás la key). El resultado del re-sondeo se anota en live-shapes.md SIN commit (openspec/ no se versiona). Después contratos por tandas con fixture→test rojo→contrato→sacar de OPAQUE_TOOLS. Las tools de forma no observada quedan con motivo "forma no observada" si no hay estructura. Cierre: ninguna opaca "pendiente L6". NO mergear a main (deploya a producción).`

### Plantilla para retomar tras una pausa

```
Retomá widget-builder. Leé tasks.md (qué tareas están [x]) y el último apply-progress (engram topic_key sdd/widget-builder/apply-progress, project dashboard-mcp, o progress.md). Confirmá la rama actual de cada repo y corré npm test + npm run typecheck para verificar la línea base antes de seguir con la próxima tarea [ ].
```
