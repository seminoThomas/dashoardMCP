# Revisión independiente del plan `widget-builder`

Fecha: 2026-10-05 · Revisor: Claude (sub-agente revisor, no autor del plan)
Alcance: `tasks.md`, `HANDOFF-DEEPSEEK.md`, `design.md` (por referencias), `proposal.md` (por referencias), `live-shapes.md` y las 6 specs, contra el código real de los repos DASH y MCP (solo lectura).

## 1. Resumen y veredicto

**Veredicto: LISTO PARA ENTREGAR** (después de las correcciones aplicadas en esta revisión).

El plan está muy bien armado: cubre los 53 requisitos, las reconciliaciones R-01…R-50 reflejan bien las specs, los números que cita coinciden con el código y los fragmentos de código son correctos en lo esencial (zod v4 `.meta()`, SDK 1.30 `registerTool`, Hono, zod v3 en `boardSchema`). Encontré **1 bloqueante y 5 importantes**, todos de coherencia interna o de referencias al código. **Están todos corregidos.** Lo que queda sin corregir son errores **de las specs** (no se pueden editar acá) que ya quedan neutralizados con filas nuevas en `tasks.md §2` (R-19, R-28, R-51), más algunas notas menores.

Conteo: **1 BLOQUEANTE · 5 IMPORTANTES · 13 MENORES** (19 en total). **Corregidos: 15** (el bloqueante, los 5 importantes y 9 menores). Sin corregir: 4 menores (están en las specs o son decisiones que no me tocan).

## 2. Hallazgos

| ID | Sev. | Dónde | Qué | ¿Corregido? |
|---|---|---|---|---|
| F-01 | BLOQUEANTE | `tasks.md` L1-13, caso 3 (y spec MTR-01, escenario "tool sin params") | Usa `conversations__sessions_active` como tool "sin params", pero `MCP/src/opsCatalog.ts:62-67` le declara el param `hours`. Con la implementación correcta, `Object.hasOwn(config,"inputSchema") === false` nunca puede pasar, así que el test no se pone verde nunca. | Sí: el caso 3 usa `crm__owners_list` (`params: {}`, `opsCatalog.ts:246-248`). Se agregó **R-19**. La spec queda con el error (ver N-01). |
| F-02 | IMPORTANTE | `tasks.md` L2-02 GREEN | Dice "McpTool: idem" (`outputSchema?: Record<string, unknown>`), pero el test (c) le pasa `"texto"`, `[1]` y `null` a `toToolInfo`, y `server/src` entra en `npm run typecheck` → falla (TS2322). | Sí: `McpTool.outputSchema?: unknown` (tipo interno, no se exporta). Se agregó **R-28**. |
| F-03 | IMPORTANTE | `tasks.md` L1-12 #6 | Dice "(se activa en L6-11)", pero quien pone `L6_CLOSED = true` es **L6-10**. | Sí. |
| F-04 | IMPORTANTE | `tasks.md` L6-01 | Manda commitear `live-shapes.md` (`docs(openspec): …`) en el "Repo MCP". El archivo vive en `openspec/` del DASH, que está *untracked* a propósito (L2-01, L6-12, HANDOFF §2). | Sí: queda sin commit y sin repo. También se aclaró en la plantilla L6 del HANDOFF. |
| F-05 | IMPORTANTE | `tasks.md` L5-12 → L5-13 | En L5-12, "Renombrar" llama a `persist`, que recién se define en L5-13. El checkpoint de L5-12 (`typecheck`) no pasa. Es una dependencia hacia adelante. | Sí: L5-12 define un `persist` mínimo y L5-13 lo amplía con el manejo del 409. |
| F-06 | IMPORTANTE | spec BRD-03 vs `tasks.md` L4-03/L4-04 | La spec dice "5 intentos con esperas 20, 40, 80, 160, 320": son 5 esperas para 5 intentos, que solo admiten 4. Ninguna fila de §2 cubría esa contradicción, así que §1.14 obligaba a DeepSeek a **PARAR**. | Sí: **R-51** (5 intentos, `[20,40,80,160]`, igual que el escenario y que L4-04). |
| F-07 | MENOR | `tasks.md` L2-05 y L3-26 | Dicen "respetar su mecanismo de skip", pero `mcpGateway.integration.test.ts` no tiene skip: su `before()` lanza si falta `../MCP`. | Sí. |
| F-08 | MENOR | `tasks.md` L3-20 (f) | Para unpivot con llave ≠ `metrica` espera "warning `key_missing`", pero el código de la misma tarea da **error** cuando es la única fuente (regla de (a)). El test saldría rojo. | Sí: se aclaró la regla general. |
| F-09 | MENOR | `tasks.md` L4-01 (b) | Pide "updatedAt actualizado" con `now` constante (`1_790_000_000_000`), y así el cambio no se puede observar. | Sí: usar un reloj que avance para ese caso. |
| F-10 | MENOR | `tasks.md` Q-04 | Remitía a la verificación manual "L5-14"; la verificación es **L5-15**. | Sí. |
| F-11 | MENOR | `tasks.md` Q-02 | Cita "design §5.12", que no existe. Es la tabla §5, fila 12. | Sí. |
| F-12 | MENOR | `tasks.md` L6-08 | Lista `confluence__spaces_list` entre las que pasan de `"pendiente L6"` a `"forma no observada"`, pero en L1-12 ya tiene motivo `TXT:`. | Sí: se aclaró que, si no se contrata, queda como está. |
| F-13 | MENOR | `tasks.md` L5-01 | `npm install recharts@~2.15.4` puede guardar otro prefijo; el test exige `"~2.15.4"`. | Sí: se agregó un gotcha. |
| F-14 | MENOR | `tasks.md` L6-01 | "Puede hacerse en paralelo a L2–L5" choca con el orden obligatorio L0→…→L6 (§0 y HANDOFF). | Sí: se hace al empezar L6, salvo que Thomas pida adelantarlo. |
| F-15 | MENOR | `tasks.md` §3 / DoD | Q-01…Q-09 figuraban como abiertas. | Sí: cada Q dice "Decisión: default aprobado por Thomas, 2026-10-05"; DoD tildado; HANDOFF §4 lo aclara. |
| N-01 | MENOR | spec `mcp-tool-registration` MTR-01 | El escenario dice "`conversations.sessions.active` (sin params)", y es falso. | No (es la spec). Cubierto por R-19. Corregir en el archive. |
| N-02 | MENOR | spec `tool-catalog` TCT-01 y encabezado | (a) El tipo `McpTool.outputSchema` no calza con su propio escenario (ver R-28). (b) El encabezado dice "L4 (TCT-05..06)", pero la matriz pone TCT-06 en L3. `tasks.md` sigue la matriz. | No (es la spec). |
| N-03 | MENOR | `tasks.md` L3-08 (b), L3-10 (b) | Las expectativas tipo `[{path:"valor",name:"valor",role:"measure",unit:"count"}]` son parciales: el `Column` real trae también `label/additive/numericString/pii`. DeepSeek tiene que comparar campo por campo o armar el objeto completo, no usar `deepEqual` contra el literal parcial. | No (aclaración menor; no confunde el objetivo). |
| N-04 | MENOR | `tasks.md` L4-09 | "Afecta también al chat IA (30 s): aceptado, documentarlo", sin decir dónde. | No: ver pregunta P-3. |

## 3. Verificaciones hechas (con evidencia)

**Cobertura de requisitos**
- Hay **53 IDs** en las specs: MOC 11, MTR 4, TCT 6, BRD 8, WDP 12, WBU 12. Los 53 están en la matriz §5 y en al menos un "Cubre" de alguna tarea. Busqué en `tasks.md` todas las menciones `MOC|MTR|TCT|BRD|WDP|WBU-n`: **ninguna cita un ID inexistente**.
- Hay **89 encabezados** `#### [ ] Lx-yy`, que coinciden con §0, §4 y el HANDOFF (4/17/5/26/10/15/12).

**MCP (`C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`)**
- `src/readOnlyOps.ts`: `READ_ONLY_TOOLS` = **82** (conté por dominio: 10+6+5+8+16+3+5+4+5+9+5+4+2) y `KNOWN_WRITE_TOOLS` = **13**, total 95. ✓
- `OPAQUE_TOOLS` de L1-12: **72** entradas (8+5+5+8+15+3+5+4+4+4+5+4+2); con las 10 contratadas da 82; ninguna escritura, ninguna inexistente. ✓
- Ops asíncronas en `opsCatalog.ts`: 5. La única que es lectura es `vehicles__vehicles_market_range`, así que 81 son síncronas (R-13 / L0-04). ✓
- `package.json` línea `test`: `src/opsCatalog.test.ts src/httpAuth.test.ts src/version.test.ts src/readOnlyOps.test.ts src/registerTools.test.ts`, que son exactamente los 5 `*.test.ts` existentes. El guardián de L0-02 empieza verde salvo por su propio archivo. `mock/` no tiene tests hoy. ✓
- Archivos de test nuevos y la tarea que los suma a la línea `test`: `src/packageJson.test.ts` (L0-02), `src/zodV4Tracer.test.ts` (L0-03), `src/outputContracts.test.ts` (L1-01), `src/contracts/contracts.test.ts` (L1-04), `mock/fixtures.test.ts` (L1-15). ✓
- `tsconfig.json`: `rootDir:"src"`, `include:["src/**/*.ts"]`, `module/moduleResolution NodeNext`, `lib: ES2022`. ✓
- SDK instalado **1.30.0**; zod instalado **3.25.76** (tiene `zod/v4` con `looseObject`, `.meta`, `toJSONSchema` y target `draft-7`). El lock tiene la entrada raíz `"@modelcontextprotocol/sdk": "^1.12.0"` (línea 11). ✓
- `registerTool(name, {inputSchema?, outputSchema?, annotations?}, cb)` existe en `dist/esm/server/mcp.d.ts:150` y acepta `ZodRawShapeCompat | AnySchema` (raw shape v3 junto con schema v4). ✓
- `registerTools.test.ts` usa el patrón `process.env.N8N_* ??=` + `await import` (§1.10). `src/index.ts:7` y `src/httpServer.ts:52` llaman `registerTools(server)` con un solo argumento. ✓
- `mock/fixtures.ts:39` es `export const fixtures`, y existen las claves `"conversations.sessions.active"` (l.79) y `"crm.pipeline.stats"` (l.185). ✓
- Rama MCP: `main` limpio (HEAD `208d8bc`). `readOnlyOps` ya está en `main`, así que L0-01 parte bien. ✓
- Las rutas "a crear" (`src/outputContracts.ts`, `src/contracts/*`, `mock/fixtures.test.ts`, …) no existen todavía. Sus carpetas padre (`src/`, `mock/`) sí; `src/contracts/` se crea en L1-01. ✓

**DASH (`C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`)**
- `server/src/tools.ts`: `toToolInfo` y `parseToolResult` existen, `McpTool` no se exporta y `McpCallResult` no tiene `structuredContent`. `tools.test.ts` tiene exactamente **5** tests de `parseToolResult`. ✓
- `toolService.ts`: `Deps{gateway,approvals,now?,catalogTtlMs?}`, `call()` termina en `gateway.callTool` y `find()` existe. `approvals.ts` exporta `hashArgs` (sha256 de JSON canónico con claves ordenadas, o sea, equivalente a `stableStringify`), `toPublic`, `Args`, etc. ✓
- `app.ts`: el middleware Bearer está en `app.use("/api/*")` (l.48) y devuelve 401 `{error:"unauthorized"}`; `AppDeps` no tiene `boards`. ✓
- `config.ts`: `loadConfig` es pura y `REQUIRED` tiene 3 variables. `index.ts` no usa top-level await todavía (module ESNext lo permite). ✓
- `web/vite.config.ts:17`: `optimizeDeps.include` = `react`, `react-dom/client`, `react/jsx-dev-runtime`, `react-markdown`, `remark-gfm` (5 entradas, con el comentario del "Outdated Optimize Dep"). ✓
- `web/src/lib`: `types.ts` reexporta `ToolInfo/ToolResult/Catalog` desde el server; `widgets.ts` tiene `DateRange`, `lastDays`, `buildWidgetArgs` y **14** `WIDGETS`; `format.ts` tiene `humanizeKey` (con `LABELS`), `formatNumber/Money/Duration`, y comprobé a mano los resultados esperados de `formatByUnit`; `widgetViews.ts` tiene `ENUMS` con `SLA_OK/SLA_WARNING` y sin `SLA_BREACHED`; `api.ts` tiene `api<T>`, `ApiError{status,body}` y `getToken` con try. ✓
- `styles.css`: existen `--panel --border --muted --warn --accent --accent-text`, el bloque `@media (prefers-color-scheme: dark)`, `.widgets minmax(380px,1fr)`, `.banner.bad`, `.note`, `.table-wrap`, `table.data`, `.badge` y `.widget-error`. ✓
- `DataView.tsx`: `WidgetCard` usa `requestId` (el patrón anti-carrera que cita WBU-08) y la clase `card widget`. `App.tsx:95` monta `<DataView catalog={catalog} />` sin `active`. ✓
- SDK instalado **1.31.0**; el lock tiene la entrada raíz `^1.12.0` (línea 12). `.gitignore` no tiene `data/`; `env.example` y `README.md` existen. ✓
- Las rutas "a crear" (`server/src/boardLimits.ts`, `boardSchema.ts`, `boardStore.ts`, `web/src/lib/{timeBuckets,…}.ts`, `web/src/components/{ChartView,…}.tsx`) no existen todavía. Sus carpetas padre existen (`server/src/`, `web/src/lib/`, `web/src/components/`). ✓

**Reconciliaciones R-01…R-50 contra las specs**
- Las revisé una por una contra el texto de las specs. Todas reflejan bien lo observable. Las que se apartan de la spec lo hacen por decisión explícita de Thomas (R-12, R-36) o con su aprobación ahora (R-37 / Q-03, R-49 / Q-08).
- Los 18 códigos de aviso de R-30 son idénticos a la unión `WarningCode` de WDP-06.
- Comparé carácter por carácter los textos literales (avisos WDP-06/08/09/10, mensajes BRD-04/06, textos WBU-04/05/06/08/09) entre tareas y specs: coinciden.

**Seguridad**
- Los fixtures solo usan `+520000000001`, `sesion-0001`, `Asesor A` y textos "sintético". Nada de `.env`.
- La URL de producción aparece solo como referencia en L6-01, con permiso obligatorio.
- El build está prohibido (§1.2, HANDOFF §3.1). La única instalación (`recharts`) está acotada a L5-01.
- `main` del MCP está prohibido en todas partes.

## 4. Preguntas abiertas para Thomas (no bloquean la entrega)

- **P-1 (BRD-03):** ¿Confirmás **5 intentos con 4 esperas `[20,40,80,160]`** (R-51)? La otra lectura posible de la spec es 6 intentos con 5 esperas (incluyendo 320 ms).
- **P-2 (README del DASH):** la sección "Puesta en marcha" dice que el MCP va en la rama `feat/mcp-readonly-hint` "hasta que se mergee", pero eso ya está en `main`. ¿Querés que L4-08 lo actualice de paso, o lo dejamos fuera de alcance?
- **P-3 (TCT-05):** la caché de lecturas de 30 s también afecta al chat IA (lo dice la spec y está aceptado). ¿Lo documentamos en el README, en la misma sección que agrega L4-08?
- **P-4 (archive):** ¿corregimos en el archive las specs MTR-01 (escenario sin params), TCT-01 (tipo `McpTool`), BRD-03 (esperas) y el encabezado de `tool-catalog`, para que la spec principal quede limpia?

## 5. Archivos tocados en esta revisión

- `tasks.md`: R-19, R-28 y R-51 nuevas; §3 cerrada con las decisiones; correcciones en L1-12, L1-13, L2-02, L2-05, L3-20, L3-26, L4-01, L5-01, L5-12, L5-13, L6-01 y L6-08; DoD.
- `HANDOFF-DEEPSEEK.md`: §4 (Q aprobadas) y plantilla L6 (re-sondeo sin commit).
- `REVIEW.md`: este informe.
- No se tocaron specs, `design.md`, `proposal.md` ni código de ningún repo.
