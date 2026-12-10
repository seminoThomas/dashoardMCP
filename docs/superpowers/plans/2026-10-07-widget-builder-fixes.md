# Widget builder + output contracts: arreglos de la revisión adversarial y pulido de UI

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox syntax.

**Goal:** Cerrar los 7 hallazgos *Important* de la revisión adversarial (4 en el dashboard, 3 en el MCP) y arreglar la UI del constructor de tableros (controles ilegibles en modo oscuro), sin cambiar el contrato público ni la compuerta de escrituras.

**Architecture:** Cambios acotados sobre las ramas existentes (`feat/widget-builder` en `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`, `feat/output-contracts` en `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`), un commit por tarea, tests primero. La lógica nueva va a módulos puros testeables (no hay jsdom).

**Tech Stack:** TypeScript estricto, Hono, React 18, Vite, Recharts, `node:test` + `tsx`, zod, `@modelcontextprotocol/sdk`.

**Spec / contexto:** `openspec/changes/widget-builder/` (specs y `design.md`) y las revisiones adversariales (hallazgos citados verbatim en cada tarea).

## Global Constraints

- **No cambiar** la compuerta de escrituras (`ToolService.call` → `approval_required` si el catálogo está stale o la tool no es de solo lectura; aprobaciones de un solo uso, atadas al hash, con scope). Ninguna tarea puede ejecutar una escritura sin aprobación.
- Mantener verdes las suites: dashboard `npm test` (398 tests al empezar) y `npm run typecheck`; MCP `npm test` (108 al empezar) y `npx tsc --noEmit -p tsconfig.json`. Cada tarea termina con sus tests nuevos más la suite completa de su repo.
- **Reglas del usuario (innegociables):** nunca leer ni crear `.env`; **nunca builds** (`tsc` con emit, `vite build`, `npm run build`); no usar `cat`/`grep`/`find`/`sed`/`ls` en shell (usar Read/Glob/Grep o `rg`; `fd`, `bat`, `eza`, `sd` NO están instalados); crear y editar archivos solo con Write/Edit (nada de heredocs/`printf` para escribir archivos); commits convencionales **sin** `Co-Authored-By` ni atribución de IA; `git add` solo los archivos de la tarea; sin push, sin merge, sin cambiar de rama (cada repo ya está en su rama de trabajo); sin subagentes.
- Comentarios y mensajes en español; imports del server con extensión `.js`; imports relativos sin extensión en `web/`; TDD (test primero, verlo fallar por la razón correcta, código mínimo, verlo pasar).
- No tocar los puertos del usuario (5173/8788/8787). El sandbox de UI vive en: vite `http://localhost:45173`, API `127.0.0.1:48788`, MCP `127.0.0.1:48787`, mock `44200`, token de prueba `ui-sandbox-token-0123456789`. No lo apagues ni lo reinicies.
- Las tareas 5-7 se ejecutan en el repo del MCP; el resto en el repo del dashboard. Las rutas de cada tarea son relativas a SU repo.

---

### Task 1: Argumentos de fuente tipados en SourceEditor (dashboard)

**Hallazgo (verbatim):** "Source parameters are saved as raw strings, so widgets with a numeric or boolean parameter always fail. `SourceEditor.tsx` `setArg` stores `e.target.value` exactly as typed. It ignores the field kind from `fieldsFromSchema` and skips the existing `buildArgs` coercion (trim, `Number()`, drop empty, JSON). Clearing a field leaves `""` behind. `runWidget` spreads `s.args` unchanged. Boolean and enum fields get free-text inputs. Failure: `conversations__sessions_active` declares `hours: z.number().int()`. A user types `48`, the board saves `{hours:"48"}`, and the MCP's zod check rejects it. The widget then shows 'La fuente a falló' permanently, because the bad args are stored in the board."

**Files:** `web/src/components/SourceEditor.tsx` (línea ~51 `setArg`, ~128 input), `web/src/lib/schemaForm.ts` (`fieldsFromSchema`, `buildArgs`, `Field`), `web/src/lib/runWidget.ts`; nuevo módulo puro `web/src/lib/sourceArgs.ts` + `web/src/lib/sourceArgs.test.ts`.

**Requisitos:**
- Módulo puro `sourceArgs.ts` que, dado `fields: Field[]` (de `fieldsFromSchema`, sin `from`/`to`), los `args` actuales de la fuente y un cambio `(name, rawValue)`, devuelva los `args` nuevos con el valor **tipado** según `field.kind`: `integer`/`number` → `Number` (entero válido para `integer`), `boolean` → boolean, `enum` → el string de la opción, `json` → `JSON.parse`, `string` → string recortado; un valor vacío **elimina la clave** (nunca deja `""`); un valor inválido (no numérico, JSON roto, no entero en `integer`) **no se guarda** y devuelve el mensaje de error del campo (reutilizá los mensajes de `buildArgs`: "Número inválido", "Debe ser un entero", "JSON inválido", "Requerido" para requeridos vacíos). Reutilizá la lógica de `buildArgs` en lugar de duplicarla (extraé un helper compartido en `schemaForm.ts` si hace falta, sin cambiar el comportamiento ni romper `schemaForm.test.ts`).
- `SourceEditor.tsx`: mantener el texto que el usuario está tipeando en un estado local por campo (para poder tipear "1." o "-" sin perderlo), guardar en `source.args` solo valores válidos tipados, mostrar el error del campo debajo del input, y renderizar `<select>` para campos `enum` (con opción vacía "—") y casilla para `boolean`. Mantener los `id`/`aria-label` actuales de los campos (los usan los tests y el e2e).
- `runWidget.ts` no debe enviar claves con `""`: si el board ya guardado trae `""` o `null`, se descartan al armar los args (test).

**Tests primero (`sourceArgs.test.ts` + el de `runWidget` existente):** `hours` integer "48" → `48` (number); "4.5" en integer → error y args sin cambio; vaciar un campo opcional elimina la clave; campo requerido vacío → error "Requerido"; enum guarda el string; boolean guarda true/false; JSON válido/ inválido; `runWidget` descarta `""`.

**Fuera de alcance:** el resto del editor, estilos (Task 9), el servidor.

**Commit:** `fix(web): los argumentos de cada fuente se guardan tipados segun el schema de la tool`

---

### Task 2: Una sola lectura de catálogo al guardar un tablero (dashboard)

**Hallazgo (verbatim):** "Saving a board can make one catalog fetch per source while the MCP is down. `server/src/app.ts` `writeToolIn` calls `await deps.tools.find(s.tool)` for each source in sequence. `find` → `getCatalog()`, and when the cache is stale or missing, `getCatalog()` retries `listTools()` on every call, with no sharing of an in-flight fetch. During an MCP outage a PUT for a board with 20 widgets × 2 sources makes 40 MCP connections in a row. If the MCP hangs instead of refusing, each attempt waits for the SDK request timeout, so saving appears frozen. Fix: call `getCatalog()` once in a try/catch, build a `Map` by name, and loop over that."

**Files:** `server/src/app.ts` (`writeToolIn`), tests en `server/src/boardsRoutes.test.ts`.

**Requisitos:**
- `writeToolIn` llama a `deps.tools.getCatalog()` **una sola vez** por request (dentro de try/catch: si falla, se mantiene el comportamiento actual "catálogo caído → se acepta"), arma un `Map<string, ToolInfo>` y recorre todas las fuentes contra ese mapa. Sin cambios de códigos de estado ni de mensajes.
- Agregar un comentario en español junto a la función explicando que la regla "desconocida o catálogo caído → se acepta" es defensa en profundidad y que la protección real es la compuerta de `ToolService.call` (el run path no ejecuta nada sin pasar por ella).

**Tests primero:** un tablero con 3 widgets × 2 fuentes (6 fuentes) guardado (POST y PUT) con un gateway falso cuyo `listTools` cuenta llamadas: se llama **1** vez (no 6) y con `listTools` lanzando error el guardado igual responde como antes (se acepta) llamando a `listTools` 1 sola vez; una tool de escritura conocida en cualquier fuente sigue dando 400 "no es de solo lectura".

**Commit:** `fix(server): guardar un tablero consulta el catalogo una sola vez`

---

### Task 3: Invalidar el caché de lecturas tras ejecutar una escritura aprobada (dashboard)

**Hallazgo (verbatim):** "The read cache is not cleared after an approved write, so reads right after a write can be up to 30 s stale. `server/src/toolService.ts` `cachedRead` and `claimAndRun`. In chat, the model reads `crm__contacts_notes_list`, then the user approves `crm__contacts_note_create`, and the model reads the list again with the same args. It gets the cached list without the new note and tells the user the note does not exist. In-flight sharing can also attach a read to a request that started before the write. Fix: `this.reads.clear()` after `claimAndRun` runs a non-readOnly tool (simplest: after any executed approval). Add a test."

**Files:** `server/src/toolService.ts`, `server/src/toolService.test.ts`.

**Requisitos:** en `claimAndRun`, cuando la aprobación se ejecuta (la llamada al gateway terminó, con `ok` true o false), vaciar **todo** el caché de lecturas (`this.reads.clear()`), incluidas las entradas en vuelo, para que cualquier lectura posterior arranque de cero. No vaciar si el resultado fue `rejected`. Documentar con un comentario en español.

**Tests primero:** (a) leer una tool de lectura dos veces con los mismos args → el gateway se llama 1 vez (comportamiento actual, no romperlo); (b) leer, aprobar y ejecutar una escritura, leer de nuevo con los mismos args → el gateway se llama una 2.ª vez; (c) una aprobación rechazada (`hash_mismatch`/`expired`) NO vacía el caché; (d) una lectura en vuelo cuando se ejecuta la escritura: la lectura posterior a la escritura no comparte la promesa vieja.

**Commit:** `fix(server): una escritura aprobada invalida el cache de lecturas`

---

### Task 4: El editor de tableros no pierde ediciones (dashboard)

**Hallazgo (verbatim):** "The board editor can lose edits without telling the user, which WBU-05 forbids. `BoardsView.tsx` `persist` and `persistWith`. (a) `persist` takes `board.version` from the current render, and nothing is disabled while a PUT is in flight. Clicking ↓ twice quickly makes the second PUT send the old version, so the user hits their own 409. The conflict draft was built from the old `board.widgets`, so 'Sobrescribir con mi versión' saves a draft that never contained the first move. The first move disappears. (b) `persistWith` clears the conflict before sending the PUT. If another 409 comes back (a third writer), it only calls `setErr(generic message)`. The draft is gone and the banner is not shown again. Fix: keep a `saving` flag that blocks edits while a PUT is in flight (or queue PUTs on the latest version). In `persistWith`, handle a 409 by calling `setConflict({server: body.board, draft: input})` again."

**Files:** `web/src/components/BoardsView.tsx`; nuevo módulo puro `web/src/lib/boardSaver.ts` + `web/src/lib/boardSaver.test.ts`.

**Requisitos:**
- Extraer la lógica de guardado a un módulo puro `boardSaver.ts` con el `put` inyectado (`(boardId, input, baseVersion) => Promise<{status:"ok",board}|{status:"conflict",board}|{status:"error",message}>`) que **serialice** los guardados: mientras hay un PUT en vuelo, los siguientes se encolan y se envían con la **versión más reciente confirmada** y sobre el borrador más reciente (cada cambio parte del resultado anterior, nunca de un render viejo); expone el estado `saving` para bloquear/deshabilitar los controles de edición mientras dura.
- Ante un 409 (incluido uno repetido al sobrescribir) el módulo devuelve el conflicto con `{server: board del servidor, draft: input}` y `BoardsView` **vuelve a mostrar el banner de conflicto** con ese borrador; el borrador nunca se descarta salvo que el usuario elija "Usar la del servidor" o el guardado tenga éxito. Un error de red/500 conserva el borrador y lo informa con el mensaje existente.
- `BoardsView.tsx` usa el módulo (sin cambiar textos, `aria-label`s ni la estructura que usa `e2e/boards.spec.ts`); los botones de edición (mover widget, borrar, guardar editor) se deshabilitan mientras `saving` sea true.

**Tests primero (`boardSaver.test.ts`, con `put` falso y promesas controladas):** dos cambios consecutivos mientras el primero está en vuelo → el 2.º PUT usa la versión devuelta por el 1.º y contiene AMBOS cambios; 409 en el 1.º → conflicto con el borrador completo; "sobrescribir" que vuelve a dar 409 → vuelve a quedar en conflicto con el borrador intacto (no se pierde); éxito tras sobrescribir actualiza la versión; error de red conserva el borrador; `saving` es true solo mientras hay PUT en vuelo.

**Commit:** `fix(web): el guardado de tableros se serializa y los conflictos 409 no pierden el borrador`

---

### Task 5 (repo MCP): Identificadores tolerantes en los contratos de salida

**Hallazgo (verbatim):** "A contract mismatch makes the server error out and the payload is lost, for every consumer, with no switch to turn it off. In `server/mcp.js` (`validateToolOutput`), a failed `safeParse` throws an `McpError`; the catch returns `createToolError`: `isError: true`, 'Output validation error: …', and no `structuredContent`. The original `content[0].text` is thrown away too. What breaks: a read that works today. What triggers it: a type change in a field the sample only ever saw as null or string. Example: n8n starts returning `contact_id` as a number in `sessions_list` / `sessions_active`. `sessionRow` types it as `text()` = `z.string()` (`src/contracts/shared.ts:17-21`), so every call fails. Same exposure: `_id: text()`, `handoffs_list.items.id: text()`, `owner_id: piiText()`, `folio_ot: text()`, `ultimas: z.array(obj({}))` (fails if items are scalars), `faltantes: z.array(z.string())`. Smallest fix: type every identifier field as `dimension()` (scalar union) instead of `text()`."

**Repo:** `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP` (rama `feat/output-contracts`). **Files:** `src/contracts/shared.ts`, `handoff.ts`, `crm.ts`, `conversations.ts`, `intake.ts`, `delivery.ts`, `followup.ts`, `obs.ts` según corresponda; `src/contracts/contracts.test.ts`.

**Requisitos:**
- Todo campo **identificador** (`_id`, `id`, `*_id`, `folio*`, `contact_id`, `session_id` y similares, incluidos los de `piiText()`/`text()` que representan ids) pasa a aceptar escalar `string | number` (usá el helper `dimension()` existente o crea uno equivalente `identifier()` en `shared.ts`), conservando `nullable().optional()` y los metadatos `x-*` que ya llevan (PII, etc.: revisá cómo `piiText()` marca el campo y no pierdas esa marca).
- `ultimas` y `faltantes` toleran elementos escalares o strings no vacíos o no (`z.array(z.unknown())` o unión escalar/objeto), sin perder los metadatos existentes.
- Los demás campos no identificadores NO se tocan (no relajes tipos de montos, fechas ni enums).

**Tests primero (`contracts.test.ts`):** para cada contrato afectado, una fixture donde el id llega como **número** (y otra donde llega como string, ya cubierta) valida; `ultimas` con escalares valida; un campo no identificador con tipo equivocado (por ejemplo `amount` booleano) sigue fallando donde ya fallaba.

**Commit:** `fix(contracts): los identificadores aceptan string o numero en los contratos de salida`

---

### Task 6 (repo MCP): Interruptor `MCP_OUTPUT_SCHEMAS=off`

**Hallazgo (verbatim):** "...there is no env flag or fallback. A kill switch (e.g. env `MCP_OUTPUT_SCHEMAS=off`, so `registerTools` skips `outputSchema` / `structuredContent`) can then be rolled back without a redeploy of code."

**Repo:** `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`. **Files:** `src/registerTools.ts`, `src/outputContracts.ts` (si hace falta), `src/registerTools.test.ts`, `env.example`, `README.md`.

**Requisitos:**
- Si `process.env.MCP_OUTPUT_SCHEMAS` es `off` (comparación sin distinguir mayúsculas ni espacios), `registerTools` registra **todas** las tools como antes de los contratos: sin `outputSchema` y devolviendo solo `content` (sin `structuredContent`). Cualquier otro valor (o ausente) deja el comportamiento actual (contratos activos). Se evalúa **al registrar** (cada request del modo HTTP crea un server nuevo, así que un cambio de env + reinicio basta).
- Los nombres de las 95 tools, `readOnlyHint` (para tools con y sin params) y el marcador async "Operación asíncrona" quedan IDÉNTICOS en ambos modos.
- Documentar la variable en `env.example` (comentario en español: para qué sirve y cuándo usarla) y en el `README.md` (sección corta).

**Tests primero (`registerTools.test.ts`, usando el servidor falso que ya usan los tests):** con `MCP_OUTPUT_SCHEMAS=off` ninguna tool registra `outputSchema` y el callback devuelve resultado sin `structuredContent` (tanto en éxito como en error y en async); sin la variable (y con otro valor, p. ej. `on`) los contratos siguen activos como hoy; en ambos modos los 95 nombres y los `readOnlyHint` coinciden. Restaurar el valor original de la variable al terminar cada test.

**Commit:** `feat(mcp): interruptor MCP_OUTPUT_SCHEMAS=off para desactivar los contratos de salida`

---

### Task 7 (repo MCP): Envelope de n8n validado en `n8nClient`

**Hallazgo (verbatim):** "The spec assumption 'the SDK does not validate `ok:false`' is only true on the server. `client/index.js` validates `structuredContent` whenever it is present, including on `isError` results. `toCallToolResult` always sends `structuredContent`, even on errors. Scenario: n8n answers 200 with `{ok:false, error:{code,message}}`. `n8nClient.ts:58` casts `body.error as string` without checking. Any SDK client that has called `listTools` throws `McpError` 'Structured content does not match…' instead of returning the error result. The same `as` casts apply to `took_ms`, `trace_id` and `job_id` (`n8nClient.ts:44, 56-60`). For writes this is worse: the write already happened, the client sees a failure, and a retry duplicates the side effect. Fix: coerce the envelope in `n8nClient` with `typeof` checks. For example, if `error` is not a string, `JSON.stringify` it; drop `took_ms` if it is not a number; `String(job_id)`."

**Repo:** `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`. **Files:** `src/n8nClient.ts`; nuevo `src/n8nClient.test.ts` (**agregalo a la lista del script `test` de `package.json`**: `src/packageJson.test.ts` falla si un archivo de test no está listado); si `callN8n` no es testeable sin red, extraé el armado del envelope a una función pura exportada (por ejemplo `normalizeEnvelope(body, traceId)`) y testeala; el `fetch` del test puede inyectarse con `globalThis.fetch` sustituido y restaurado.

**Requisitos (envelope devuelto por `callN8n`):**
- `error`: string tal cual; si no es string y no es null/undefined → `JSON.stringify` (si falla, `String(...)`); si el body trae `ok:false` sin `error`, mantener el comportamiento actual.
- `took_ms`: solo si es número finito (si no, se omite).
- `trace_id`: string si viene string; si no, el `trace_id` generado/pasado.
- `job_id` (respuesta 202 y campo del body): `String(job_id)` si no es null/undefined.
- `ok`: boolean (si viene otro tipo, se mantiene el default actual `true` para 2xx) y el resto del comportamiento (conversión de timestamps a CDMX, 202, `!res.ok`, errores de red/timeout) sin cambios.

**Tests primero:** n8n responde `{ok:false, error:{code:"X",message:"Y"}}` → `error` es un string JSON y el envelope pasa la validación del contrato; `took_ms:"12"` se omite; `trace_id:123` cae al generado; `job_id:42` → `"42"`; el caso feliz y los caminos 202/!ok/timeout siguen igual.

**Commit:** `fix(mcp): el envelope de n8n se normaliza antes de armar la respuesta`

---

### Task 8: Base de estilos: controles legibles en claro/oscuro, botones y UTF-8 (dashboard)

**Causa raíz (verificada):** `web/src/styles.css:15` hace `color: inherit` en todos los controles, pero el fondo solo se define para `.filters`, `.field` y `.chat-input` (línea 27); los controles de `.board-bar` no tienen fondo → texto claro sobre el blanco del navegador en modo oscuro (selector de tablero, input "Nombre del tablero", `option`s). Falta `color-scheme`. Además `styles.css` tiene un byte UTF-8 inválido en el offset 7998 (el comentario "gráficos"): único archivo del repo con ese problema.

**Files:** `web/src/styles.css`; nuevos tests `web/src/lib/stylesBase.test.ts` y `server/src/encoding.test.ts`.

**Requisitos:**
- `:root { color-scheme: light dark; }` (y que el tema oscuro por `prefers-color-scheme` siga funcionando).
- Regla **base global** para `input, select, textarea` (no por contenedor): `background: var(--panel)`, `color: var(--text)`, borde `1px solid var(--border)`, radio 8px, padding 8px 12px, `::placeholder` en `var(--muted)`, `:focus-visible` con anillo del color de acento (`outline: 2px solid var(--accent)`, offset), `:disabled` atenuado; `option` con fondo/color de los tokens. Eliminar las reglas por contenedor que quedan redundantes (`.filters input…`, `.editor .field input…`, `.measure-add select`, etc.) conservando lo que sea específico de layout (padding distinto, ancho, `flex:1`).
- **Sistema de botones único** sobre `.btn`: variantes primario (default), `.secondary`, `.ghost`, `.danger`, con `:hover`, `:active`, `:focus-visible` y `:disabled` legibles en ambos temas; los botones sueltos de la barra de tableros ("Renombrar", "Borrar tablero", "Actualizar todo", "Agregar widget", etc.) deben usar estas clases (ajustá el marcado de `BoardsView.tsx` SOLO con clases, sin tocar textos, `aria-label`s ni lógica).
- Reescribir `styles.css` con codificación **UTF-8 válida** (corregí el `gráficos` y cualquier otro carácter acentuado).
- Variables nuevas de diseño en `:root`: escala de espaciado (`--space-1..6`), radios (`--radius-sm/md/lg`), sombra sutil (`--shadow-sm`); usarlas en lo que toques, sin reescribir toda la hoja.

**Tests primero:**
- `stylesBase.test.ts` (lee `web/src/styles.css` como texto): existe `color-scheme` con `light` y `dark`; existe una regla base que incluye `input`, `select` y `textarea` con `background` y `color`; existe `:focus-visible` para controles; `.btn` define `:disabled`, `.secondary`, `.ghost`, `.danger`. (Candado anti-regresión del bug del contraste.)
- `encoding.test.ts`: recorre los archivos `.ts`, `.tsx`, `.css`, `.md`, `.json`, `.html` del repo (excluyendo `node_modules`, `.git`, `.superpowers`, `data`, `dist`, `test-results`, `playwright-report`) y falla si alguno no decodifica como UTF-8 estricto (`new TextDecoder("utf-8", {fatal:true})`) o contiene el carácter de reemplazo U+FFFD.
- Verificación visual (no sustituye los tests): con el navegador integrado en `http://localhost:45173` (token de prueba), pestaña Datos → "Mis tableros", en **modo oscuro y claro** (`resize_window` con `colorScheme`), capturá la barra de tableros y confirmá que selector, input y botones son legibles; adjuntá las rutas de las capturas al reporte. Si el navegador no responde, decilo y seguí solo con los tests.

**Fuera de alcance:** reestructurar el marcado de la barra y del editor (Task 9).

**Commit:** `fix(web): controles y botones legibles en modo claro y oscuro, y styles.css en UTF-8 valido`

---

### Task 9: Barra de tableros, estado vacío y editor de widgets pulidos (dashboard)

**Diseño aprobado por el usuario (pulir la paleta actual, sin rediseñar la identidad):**
1. **Barra de tableros** reorganizada: a la izquierda el selector del tablero actual (con etiqueta "Tablero") y sus acciones "Renombrar" y "Borrar tablero" (peligro, con confirmación como ya hace); a la derecha "Agregar widget" (primario) y "Actualizar todo" (secundario); "Nuevo tablero" pasa a un grupo compacto propio (input + botón) con su etiqueta, separado del selector (hoy el selector y el input de nombre se confunden).
2. **Estado vacío** amable cuando no hay tableros: tarjeta con el texto actual "Todavía no hay tableros. Creá el primero." y el input + botón de creación dentro de la tarjeta (no dos controles sueltos).
3. **Editor de widgets**: secciones como tarjetas con título visible (General / Llave del cruce / Fuentes / Validación) en lugar de `fieldset` con leyenda gris, rejilla alineada con espaciado consistente, tarjetas de fuente con cabecera clara, franja de validación con mejor contraste y pie con "Guardar widget" (primario) y "Cancelar" (ghost) pegado al fondo del editor.
4. Pulido general: espaciado con la escala `--space-*`, radios y sombra sutil de la Task 8, foco visible en pestañas y sub-pestañas, `hover` en tarjetas de widget.

**Files:** `web/src/components/BoardsView.tsx`, `WidgetEditor.tsx`, `SourceEditor.tsx`, `BoardWidgetCard.tsx` (solo marcado/clases), `web/src/styles.css`.

**Restricciones:** NO cambiar textos visibles, `aria-label`s, `id`s ni la semántica que usan los tests y `e2e/boards.spec.ts` (si cambiás un `fieldset`/`legend` por secciones, mantené los nombres accesibles: usá `role="group"` con `aria-labelledby` o `aria-label` con el mismo texto). No tocar lógica ni `boardSaver`. Si un test de `web/src/lib/*.test.ts` depende de nombres de clase, ajustalo solo si el cambio de clase es intencional y explicalo en el reporte.

**Verificación:** `npm test` y `npm run typecheck` verdes. Si Playwright y sus navegadores están instalados, correr `npm run e2e`; si no, decirlo (no instalar navegadores). Verificación visual con el navegador integrado en `http://localhost:45173` (token de prueba) en **claro y oscuro**: barra con 0 tableros (estado vacío), barra con un tablero ("Demo UI" ya existe en el sandbox; creá otro si hace falta), editor de widget abierto con una fuente agregada; capturas en el reporte. La API del sandbox corre código anterior a las Tasks 1-4 (no la reinicies): si una interacción depende de ellas, limitate a verificar estilos.

**Commit:** `feat(web): barra de tableros, estado vacio y editor de widgets rediseñados`
