# widget-builder-ui — Especificación (capability NUEVA, Dashboard web)

## Propósito

Sub-vista **"Mis tableros"** dentro de la pestaña **Datos**: crear/editar/borrar tableros compartidos y widgets que cruzan N fuentes (tools del MCP con contrato), ejecutarlos vía `POST /api/tools/:name/call` y dibujarlos con Recharts (barras, líneas, torta, tabla), mostrando avisos. Los 14 widgets existentes NO se tocan.

Repo: `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`. Lote: L5 (depende de L2, L3, L4). **No hay tests de componentes React** (no existe jsdom/RTL): los `.tsx` son finos; toda decisión vive en funciones puras de `web/src/lib` con test. Verificación del lote: manual, guiada con Thomas en `npm run dev:web` (NO se corre `build`).

## Archivos

| Archivo | Tipo | Rol |
|---|---|---|
| `web/src/views/DataView.tsx` | modificar | Sub-navegación "Widgets fijos" / "Mis tableros"; recibe `active: boolean` |
| `web/src/App.tsx` | modificar | `<DataView catalog={catalog} active={tab === "data"} />` |
| `web/src/components/BoardsView.tsx` | nuevo | Lista de tableros, selector, grilla de widgets, banner 409 |
| `web/src/components/WidgetEditor.tsx` | nuevo | Editor de un widget (fuentes, medidas, llave, grano, gráfico, rango) |
| `web/src/components/SourcePicker.tsx` | nuevo | Lista de tools (habilitadas/deshabilitadas con motivo) |
| `web/src/components/ChartView.tsx` | nuevo | Recharts; `export default`, cargado con `React.lazy` |
| `web/src/components/BoardWidgetCard.tsx` | nuevo | Tarjeta de un widget: decide si monta `ChartView` (`shouldMountChart`), muestra avisos de ejecución, chips de fuentes y `Actualizado hh:mm` |
| `web/src/components/WarningsList.tsx` | nuevo | `<ul className="chart-warnings">` de avisos, `warn` antes que `info` |
| `web/src/components/SourceEditor.tsx`, `FieldHint.tsx` | nuevo | Editor de una fuente; ayuda de campo (`Hint`) |
| `web/src/lib/api.ts` | modificar | helpers de boards |
| `web/src/lib/widgetDraft.ts` | nuevo (puro, con test) | Operaciones sobre el borrador del widget |
| `web/src/lib/chartMount.ts`, `warnings.ts`, `concurrency.ts` | nuevo (puros, con test) | `shouldMountChart`; `extraRunWarnings`/`orderWarnings`; `createLimiter` |
| `web/src/lib/dateRange.ts` | nuevo (puro, con test) | Rango personalizado (WBU-13); reutiliza `server/src/dateRange.ts` |
| `web/src/lib/toolLabels.ts`, `sourcePicker.ts` | nuevo (puros, con test) | Nombres legibles y búsqueda (WBU-14) |
| `web/src/lib/fieldHelp.ts`, `issueLabels.ts` | nuevo (puros, con test) | Ayudas de campo y etiquetas de validación (WBU-15) |
| `web/src/styles.css` | modificar | Paleta `--series-1..8` + clases del constructor |
| `web/vite.config.ts` | modificar | `optimizeDeps.include` suma `"recharts"` |
| `package.json` | modificar | `"recharts": "~2.15.4"` en `dependencies` (NO 3.x, NO `react-is`) |

---

## Requirements

### Requirement: WBU-01 Dependencia Recharts 2.15.x y pre-empaquetado de Vite

`package.json` MUST declarar `"recharts": "~2.15.4"`. `web/vite.config.ts` MUST agregar `"recharts"` al arreglo `optimizeDeps.include` (hoy: `react`, `react-dom/client`, `react/jsx-dev-runtime`, `react-markdown`, `remark-gfm`) y, si Vite reporta dependencias transitivas CommonJS tardías, agregarlas con el formato `"recharts > <paquete>"`. El gráfico MUST cargarse con `React.lazy(() => import("./ChartView"))` dentro de `<Suspense fallback={<p className="muted">Cargando gráfico…</p>}>`.

#### Scenario: configuración
- GIVEN `web/vite.config.ts`
- WHEN se lee `optimizeDeps.include`
- THEN contiene `"recharts"` y conserva las 5 entradas previas

#### Scenario: sin pantalla en blanco
- GIVEN `npm run dev:web` y la pestaña Datos → "Mis tableros" con un widget
- WHEN se abre el gráfico por primera vez
- THEN no aparece el error "Outdated Optimize Dep" ni pantalla en blanco (verificación manual con Thomas)

---

### Requirement: WBU-02 Sub-vista dentro de Datos, aditiva

`DataView` MUST mostrar dos sub-pestañas (contenedor `.subnav` con `role="tablist"` y botones `role="tab"` con `aria-selected`; R-46): **"Widgets fijos"** (el contenido actual, sin cambios y por defecto) y **"Mis tableros"** (`<BoardsView catalog={catalog} active={active && sub === "boards"} />`). `BoardsView` MUST quedar **montado pero oculto** (`hidden`) al pasar a "Widgets fijos", para no perder el borrador del editor ni el tablero elegido (CODE-REVIEW BAJO-04); como `active` pasa a `false`, deja de ejecutar widgets y los gráficos se desmontan (WBU-09). La última sub-pestaña elegida MAY recordarse en `localStorage` bajo `anepsa-data-sub` (cada acceso envuelto en `try/catch`; si falla, default "Widgets fijos"). Los 14 widgets existentes (`WIDGETS`, `WidgetBody`, `toView`) MUST seguir funcionando igual.

#### Scenario: por defecto
- GIVEN un usuario que abre Datos por primera vez
- WHEN se renderiza
- THEN se ven los 14 widgets fijos y la sub-pestaña "Widgets fijos" está seleccionada

#### Scenario: storage no disponible
- GIVEN `localStorage` que lanza al leer
- WHEN se monta `DataView`
- THEN no se rompe y arranca en "Widgets fijos"

#### Scenario: App pasa `active`
- GIVEN `App.tsx`
- WHEN la pestaña activa es `chat`
- THEN `DataView` recibe `active={false}` y `BoardsView` recibe `active={false}`: no se ejecutan widgets y `BoardWidgetCard` no monta `ChartView` (ver `shouldMountChart`, WBU-09)

#### Scenario: cambiar de sub-pestaña conserva el borrador
- GIVEN el editor de un widget abierto con cambios sin guardar en "Mis tableros"
- WHEN el usuario pulsa "Widgets fijos" y vuelve a "Mis tableros"
- THEN el editor sigue abierto con su borrador y el tablero elegido sigue seleccionado

---

### Requirement: WBU-03 Cliente de API de tableros

`web/src/lib/api.ts` MUST exportar (usando el `api<T>` existente; errores como `ApiError`):

```ts
export const boardsApi = {
  list: () => api<{ boards: BoardSummary[] }>("/api/boards"),
  get: (id: string) => api<{ board: Board }>(`/api/boards/${id}`),
  create: (input: BoardInput) => api<{ board: Board }>("/api/boards", { method: "POST", body: input }),
  update: (id: string, input: BoardInput, baseVersion: number) =>
    api<{ board: Board }>(`/api/boards/${id}`, { method: "PUT", body: { ...input, baseVersion } }),
  remove: (id: string) => api<{ deleted: true }>(`/api/boards/${id}`, { method: "DELETE" }),
};
export function callToolForWidget(tool: string, args: Record<string, unknown>, opts?: { catalogStale?: boolean }): Promise<ToolResult>;
export const STALE_CATALOG_ERROR = "El MCP no respondió y no se pudo confirmar que la tool sea de lectura. Reintentá en unos minutos.";
```

`callToolForWidget` MUST hacer `POST /api/tools/${tool}/call` con `{ args }`; respuesta `{status:"ok",result}` → `result`; `{status:"approval_required"}` (HTTP 202) → `{ok:false,error:"La tool requiere aprobación: no se puede usar en un widget"}`, **salvo** que `opts.catalogStale === true`: con el catálogo desactualizado el servidor falla cerrado y responde `approval_required` para TODAS las lecturas (TCT-05/`ToolService.call`), así que el mensaje correcto es `STALE_CATALOG_ERROR` (BAJO-08) y no el de aprobación; cualquier otro `status` → `{ok:false,error:"La tool no devolvió un resultado de lectura"}`; `ApiError` (incl. 404/502) → `{ok:false,error:<message>}`. NO lanza. El `encodeURIComponent` del `id`/`tool` MUST aplicarse. `BoardsView` pasa `{ catalogStale: catalog.stale }`.

#### Scenario: 409 expone el tablero actual
- GIVEN el servidor responde 409 `{error:"version_conflict",board:{...}}` a `update`
- WHEN el llamador captura el `ApiError`
- THEN `err.status === 409` y `(err.body as any).board.version` es la versión del servidor

#### Scenario: aprobación requerida
- GIVEN `POST /api/tools/x__y/call` responde 202 `{status:"approval_required",approval:{...}}`
- WHEN `callToolForWidget("x__y",{})`
- THEN `{ok:false,error:"La tool requiere aprobación: no se puede usar en un widget"}`

#### Scenario: aprobación requerida con catálogo desactualizado
- GIVEN `POST /api/tools/x__y/call` responde 202 `{status:"approval_required",approval:{...}}` y `opts = {catalogStale:true}`
- WHEN `callToolForWidget("x__y",{},{catalogStale:true})`
- THEN `{ok:false,error:"El MCP no respondió y no se pudo confirmar que la tool sea de lectura. Reintentá en unos minutos."}` (no el mensaje de aprobación)

#### Scenario: red caída
- GIVEN `fetch` rechaza
- WHEN `callToolForWidget`
- THEN `{ok:false,error:<mensaje>}` sin lanzar

---

### Requirement: WBU-04 Lista de tableros y CRUD con control de versión

`BoardsView` MUST: al montarse (primera vez que `active` es `true`) cargar `boardsApi.list()` (no antes: carga perezosa) y mostrar un selector de tableros + botón "Nuevo tablero". Crear pide un nombre (1–80 chars; `required`, `maxLength={80}`), llama `create({name, widgets: []})` y lo selecciona. Seleccionar un tablero llama `get(id)` y guarda `board` (con su `version`) en el estado. Toda edición (agregar/editar/borrar/reordenar widget, renombrar) MUST llamar `update(id, {name, widgets}, board.version)` y reemplazar el estado con el `board` devuelto. Borrar un tablero MUST pedir `window.confirm("¿Borrar el tablero «<nombre>»? Esta acción no se puede deshacer.")` antes de `remove`. Estados de carga/vacío/error visibles: "Cargando tableros…", "Todavía no hay tableros. Creá el primero.", y un `.banner.bad` con `err.message` si la lista falla.

Límites en UI (misma fuente que `LIMITS` del servidor, importados como tipo/constante desde un módulo sin `node:*`): el botón "Agregar widget" se deshabilita con 50 widgets (`title="Máximo 50 widgets por tablero"`); "Nuevo tablero" con 100 (`title="Máximo 100 tableros"`).

#### Scenario: crear y persistir
- GIVEN la lista vacía y un usuario que escribe "Operación" y confirma
- WHEN se llama `create`
- THEN el tablero aparece seleccionado con `version 1` y al recargar la página (otro navegador, mismo token) sigue en la lista

#### Scenario: nombre vacío
- GIVEN el campo de nombre vacío
- WHEN se intenta crear
- THEN no se llama a la API (validación del formulario) y se muestra "Poné un nombre (hasta 80 caracteres)."

#### Scenario: borrar con confirmación
- GIVEN un tablero seleccionado
- WHEN el usuario pulsa "Borrar tablero" y cancela el `confirm`
- THEN no se llama `remove`

#### Scenario: lista vacía
- GIVEN `list()` devuelve `{boards:[]}`
- WHEN se renderiza
- THEN se ve "Todavía no hay tableros. Creá el primero."

#### Scenario: error de red al listar
- GIVEN `list()` rechaza con `ApiError(502)`
- WHEN se renderiza
- THEN `.banner.bad` con el mensaje y un botón "Reintentar"

#### Scenario: 401
- GIVEN `list()` rechaza con `ApiError(401)`
- WHEN se captura
- THEN se muestra el mensaje "Token inválido: volvé a ingresarlo." (el `TokenGate` existente maneja el reingreso)

#### Scenario: otra persona borró el tablero que estoy editando
- GIVEN un tablero cargado y un guardado que responde 404 `board_not_found`
- WHEN `decideSaveOutcome({status:"error",code:"not_found",...})`
- THEN el mensaje es "El tablero fue borrado por otra persona", se suelta el tablero del saver (`load(null)`), se recarga la lista y se cierra el editor (CODE-REVIEW BAJO-10)

---

### Requirement: WBU-05 Conflicto 409: nunca pérdida silenciosa

Si `update` falla con `ApiError` `status === 409` y `body.error === "version_conflict"`, `BoardsView` MUST NO descartar el borrador local y MUST mostrar un `.banner.bad` con el texto `Alguien más modificó este tablero. Se cargó la versión nueva; revisá tus cambios y volvé a guardar.` y dos botones: **"Usar la versión del servidor"** (reemplaza el estado por `body.board`, descarta el borrador) y **"Sobrescribir con mi versión"** (re-envía `update` con `baseVersion = body.board.version`). Mientras el banner esté visible, las ediciones siguientes MUST bloquearse (botones de guardado deshabilitados).

#### Scenario: dos ediciones concurrentes
- GIVEN dos navegadores con el tablero en `version 3`; el primero guarda (→ `version 4`)
- WHEN el segundo guarda con `baseVersion 3`
- THEN recibe 409, ve el banner y su borrador sigue en pantalla

#### Scenario: sobrescribir
- GIVEN el banner de conflicto con `body.board.version === 4`
- WHEN el usuario pulsa "Sobrescribir con mi versión"
- THEN se envía `PUT` con `baseVersion: 4` y, si responde 200, el estado pasa a `version 5`

#### Scenario: usar la del servidor
- GIVEN el banner
- WHEN pulsa "Usar la versión del servidor"
- THEN el tablero mostrado es `body.board` y el banner desaparece

---

### Requirement: WBU-06 Selector de fuentes (`SourcePicker`) usando solo contratos

`SourcePicker` MUST listar las tools del catálogo agrupadas por `domain` (con la etiqueta legible del dominio) y con un nombre legible por tool, con un campo de búsqueda (reglas de etiquetas y búsqueda en WBU-14). Para cada tool usa `contractState(info)` (WDP-02): las `buildable` se pueden elegir; las demás se muestran **deshabilitadas** dentro de un `<details>` "No disponibles (N)" con el motivo (`message`) al lado. Las tools de escritura NUNCA son elegibles. NO se agrega ninguna lista hardcodeada de tools: una tool nueva del MCP con `outputSchema` MUST aparecer sin cambios en el Dashboard. Si el catálogo está `stale`, mostrar `.note` "Catálogo desactualizado: el MCP no respondió."

#### Scenario: tool con contrato
- GIVEN `obs__metrics_handoff_rate` con `readOnly:true` y `outputSchema` con row sets
- WHEN se renderiza el picker
- THEN aparece habilitada

#### Scenario: STUB/opaca deshabilitada con motivo
- GIVEN `plates__plates_catalog` con `outputSchema["x-shape"] === "opaque"`
- WHEN se renderiza
- THEN está dentro de "No disponibles" con el texto "Sin contrato de datos todavía" y no se puede elegir

#### Scenario: MCP viejo
- GIVEN un catálogo sin ninguna `outputSchema`
- WHEN se renderiza
- THEN todas están en "No disponibles" con "Esta tool aún no declara contrato" y el resto de la app funciona

#### Scenario: tool nueva aparece sola
- GIVEN una tool inventada `obs__nueva_metrica` con contrato válido
- WHEN llega en el catálogo
- THEN aparece habilitada sin tocar código del Dashboard

---

### Requirement: WBU-07 Editor de widget y operaciones puras del borrador

`web/src/lib/widgetDraft.ts` MUST exportar funciones PURAS (con `widgetDraft.test.ts`), que el `WidgetEditor` usa sin lógica propia:

```ts
export function emptyWidget(): WidgetInput;                                   // chart:"bar", range {relative,7}, key {time,day}, sources:[], layout {order:0,span:1}, title:"Nuevo widget"
export function nextAlias(sources: SourceSpec[]): string | null;              // "a","b",…,"f"; null si ya hay 6
export function addSource(w: WidgetInput, rs: { tool: string; rowSet: RowSet }): WidgetInput;   // alias=nextAlias; measures=[] ; no hace nada si ya hay 6
export function removeSource(w: WidgetInput, alias: string): WidgetInput;
export function setMeasure(s: SourceSpec, col: Column, agg?: AggName): SourceSpec;  // alta/edición; agg por defecto = col.agg ?? (col.additive ? "sum" : "avg"); respeta allowedAggs (si no permitido → el default)
export function removeMeasure(s: SourceSpec, path: string): SourceSpec;
export function defaultKeyFor(rs: RowSet): WidgetKey | null;                  // time si el row set tiene llave/columna time (grain: col.grain ?? "day"); si no dimension con by = primera columna dimension NO pii; si no null
export function keyColumnsFor(rs: RowSet, kind: "time" | "dimension"): Column[];   // candidatas a llave; en "dimension" excluye las columnas pii
export function isSaveable(w: WidgetInput): boolean;                          // título no vacío, ≥1 fuente, cada fuente con ≥1 medida
```

Reglas del editor (los `.tsx` solo cablean): el rango ofrece 1, 7, 30 días y «Personalizado…» (WBU-13); el grano ofrece `hour`/`day`/`week` (si `key.kind==="time"`); la llave dimension se escribe/elige entre las columnas `dimension` de las fuentes; cada fuente muestra sus row sets (`extractRowSets`) en un `<select>` (etiqueta `label`), sus columnas `measure` con un `<select>` de agregación limitado a `allowedAggs(col)`, y —si el row set es `record`— un checkbox "Despivotar medidas (una barra por medida)" que activa `unpivot`; si `x-requires-one-of` o `inputSchema.required` exigen args, el editor MUST mostrar los campos con `fieldsFromSchema`/`ToolForm` existentes y guardar sus valores en `source.args` (sin `from`/`to`). **Columnas `pii` (Q-01, BAJO-11; decisión de Thomas, más estricta que la redacción original):** el editor NO ofrece columnas con `pii:true` como llave de dimensión (ni en el selector de llave del widget ni en `defaultKeyFor`/`keyColumnsFor`); en la lista de medidas sí aparecen, marcadas con " (datos personales)" (por ser `dimension`, solo admiten `count`/`count_distinct`; WDP-02). El aviso `pii_dimension` de `validateWidget` (WDP-10, warning que no bloquea) queda como red de seguridad: solo se ve en tableros creados por API o editados a mano con una llave `pii`, que se guardan igual (con aviso). Los parámetros de las fuentes se persisten en el tablero compartido (Q-02, sin gating por args PII), por eso el editor MUST mostrar la leyenda «El tablero es compartido: no pongas datos de clientes en los parámetros.» junto a los parámetros. El editor MUST correr `validateWidget` en vivo y deshabilitar "Guardar widget" si hay `error`; los `warning` se muestran sin bloquear. Máximo 6 fuentes: el botón "Agregar fuente" se deshabilita con `title="Máximo 6 fuentes por widget"`.

#### Scenario: alias consecutivos
- GIVEN un widget con fuentes `a` y `b`
- WHEN `nextAlias(sources)`
- THEN `"c"`; con 6 fuentes → `null`

#### Scenario: `addSource` respeta el máximo
- GIVEN un widget con 6 fuentes
- WHEN `addSource(w, rs)`
- THEN devuelve el mismo widget sin cambios

#### Scenario: agregación por defecto de una tasa
- GIVEN una columna `{unit:"pct", additive:false, agg:"avg"}`
- WHEN `setMeasure(source, col)`
- THEN `measures[0].agg === "avg"`; y si se pide `setMeasure(source, col, "sum")` → `"avg"` (no permitido)

#### Scenario: conteo de filas
- GIVEN un row set array con columna time y el usuario pide "contar filas"
- WHEN `setMeasure(source, {path:"*", ...} as Column, "count")`
- THEN `measures[0] = {path:"*", agg:"count"}`

#### Scenario: llave por defecto
- GIVEN un row set map con `keyColumn.role:"time"`, `grain:"day"`
- WHEN `defaultKeyFor(rs)`
- THEN `{kind:"time",grain:"day"}`; para `items` con solo `etapa` (dimension) → `{kind:"dimension",by:"etapa"}`; sin columnas time/dimension → `null`

#### Scenario: guardable
- GIVEN un widget con título "X", 1 fuente con 1 medida
- WHEN `isSaveable`
- THEN `true`; con una fuente sin medidas → `false`; título `"  "` → `false`

#### Scenario: PII no se ofrece como llave
- GIVEN un row set con las columnas dimensión `etapa` y `telefono` (`pii:true`)
- WHEN `keyColumnsFor(rs, "dimension")` y `defaultKeyFor(rs)`
- THEN `telefono` NO está entre las candidatas y la llave por defecto es `{kind:"dimension",by:"etapa"}`

#### Scenario: PII en un tablero hecho por API
- GIVEN un widget guardado por API con `key:{kind:"dimension",by:"telefono"}` y la columna `telefono.pii === true`
- WHEN `validateWidget`
- THEN aparece el warning `pii_dimension` y "Guardar widget" sigue habilitado

---

### Requirement: WBU-08 Ejecución de widgets: carga perezosa, concurrencia y anti-carrera

Los widgets de un tablero MUST ejecutarse SOLO cuando `BoardsView` está activo (`active === true`) y el tablero está seleccionado; con `active === false` NO se dispara ninguna llamada. La ejecución usa `runWidget(widget, { catalog: catalog.tools, callTool: (tool, args) => callToolForWidget(tool, args, { catalogStale: catalog.stale }) })` y un **limitador GLOBAL** `createLimiter(2)` (WDP-11) compartido a nivel de módulo por TODAS las vías de ejecución ("Actualizar todo", el efecto de carga al activar/cambiar de versión y "Actualizar" por tarjeta): nunca hay más de 2 widgets simultáneos aunque se disparen dos tandas a la vez; NO se usa `mapWithLimit` (su límite es por llamada; CODE-REVIEW MED-04). Las N fuentes de cada widget van en paralelo. Una ejecución que espera cupo y es reemplazada por otra más nueva (`RunRegistry.isCurrent`) se descarta sin ejecutar. Cada tarjeta mantiene `{phase:"idle"|"loading"|"ok"|"error", run?, at?}` y descarta respuestas viejas con un `requestId` incremental (patrón de `WidgetCard`). Botón "Actualizar" por widget y "Actualizar todo". Un widget con `validateWidget(...).obsolete === true` NO se ejecuta: muestra el aviso "Este widget quedó obsoleto: la tool o su contrato cambiaron. Editalo o borralo." (sin romper el tablero).

#### Scenario: pestaña oculta
- GIVEN `active === false`
- WHEN el tablero está cargado
- THEN `callToolForWidget` no se invoca

#### Scenario: concurrencia
- GIVEN un tablero con 5 widgets
- WHEN se activa la sub-vista
- THEN nunca hay más de 2 widgets en `loading` a la vez

#### Scenario: concurrencia con dos tandas simultáneas
- GIVEN un tablero con 5 widgets, una tanda de carga en curso y el usuario pulsa "Actualizar todo"
- WHEN ambas tandas compiten
- THEN el máximo de widgets en `loading` a la vez sigue siendo 2 (limitador global)

#### Scenario: catálogo desactualizado
- GIVEN `catalog.stale === true` y el servidor responde `approval_required`
- WHEN corre un widget
- THEN la fuente falla con `STALE_CATALOG_ERROR` ("El MCP no respondió y no se pudo confirmar…") y no con el mensaje de aprobación

#### Scenario: respuesta vieja descartada
- GIVEN un widget con una ejecución lenta (id 1) y el usuario pulsa "Actualizar" (id 2)
- WHEN llega primero la respuesta 2 y luego la 1
- THEN la tarjeta muestra la respuesta 2

#### Scenario: widget obsoleto
- GIVEN un widget cuya fuente ya no está en el catálogo
- WHEN se renderiza el tablero
- THEN se muestra el aviso de obsoleto y el resto de los widgets se dibuja normal

#### Scenario: una fuente falla
- GIVEN un widget con 2 fuentes y la B devuelve `{ok:false,error:"timeout"}`
- WHEN corre
- THEN se dibuja el gráfico de A y se lista el aviso "La fuente b falló: timeout"

---

### Requirement: WBU-09 `ChartView` con Recharts (bar/line/pie/table), avisos y estados

`ChartView({ model }: { model: ChartModel })` (default export) MUST renderizar:
- `cartesian` + `line`: `<LineChart>` con una `<Line dataKey={s.key} connectNulls={false} stroke="var(--series-N)" />` por serie; **huecos `null` sin línea** (jamás 0). `bar`: `<BarChart>` con `<Bar fill="var(--series-N)" />`. Eje `left` siempre; si hay serie con `axis:"right"` → segundo `<YAxis yAxisId="right" orientation="right">` y esas series con `yAxisId="right"`. Ticks y `<Tooltip formatter>` con `formatByUnit(value, unit)`. `N = (índice % 8) + 1`.
- `pie`: `<PieChart>` con celdas `var(--series-N)`; leyenda y tooltip con `formatByUnit(value, model.unit)`.
- `table`: `<table className="data">` dentro de `.table-wrap`, valores con `formatByUnit`; `null` → `"—"`; si `truncated` → `.note` "Se muestran las primeras 500 filas."
- `empty`: `.note` "Sin datos para mostrar." (`no_rows`) o "Elegí al menos una medida." (`no_series`).
- Debajo, la lista de `warnings` como `<ul className="chart-warnings">` con `<li className="chart-warning warn|info">`; los de severidad `warn` primero.
El contenedor (`.chart-box`) MUST tener `min-width: 280px; height: 280px` y `ResponsiveContainer width="100%" height="100%" minWidth={280}`. **Montaje condicionado:** `ChartView` NO recibe `active` (R-38: es puro, `ChartView({ model })`); quien decide es `BoardWidgetCard`, que MUST montarlo solo si `shouldMountChart({ active, phase, hasRun })` (`web/src/lib/chartMount.ts`) es `true`, es decir `active && phase === "ok" && hasRun`, donde `active` es la prop que `BoardsView` recibe de `DataView`/`App` (evita el ancho 0×0 en `hidden`: CODE-REVIEW MED-01). Con `active === false` el último `run` se conserva en el estado de la tarjeta y el gráfico se vuelve a montar al reactivarse la vista. Los avisos de ejecución los muestra la propia tarjeta (ver WBU-10), no `ChartView`. Barras/líneas con color + forma/patrón accesible: cada serie tiene `<Legend>`; los datos son legibles también en `table`.
`styles.css` MUST definir `--series-1..8` en `:root` y en `@media (prefers-color-scheme: dark)`:
claro `#2f6fed #e8590c #2f9e44 #ae3ec9 #f08c00 #0c8599 #c2255c #6741d9`; oscuro `#6ea0ff #ff922b #51cf66 #da77f2 #ffd43b #3bc9db #f783ac #9775fa`.

#### Scenario: hueco en línea
- GIVEN un modelo con `data:[{x:"01/10",a__v:10},{x:"02/10",a__v:null},{x:"03/10",a__v:30}]`
- WHEN se renderiza `line`
- THEN el trazo no cruza el hueco (el punto `02/10` no se dibuja como 0)

#### Scenario: eje secundario
- GIVEN series A `unit:"pct" axis:"left"` y B `unit:"count" axis:"right"`
- WHEN se renderiza
- THEN hay dos ejes Y y la serie B usa `yAxisId="right"`

#### Scenario: tabla con nulos
- GIVEN `kind:"table"` con una celda `null`
- WHEN se renderiza
- THEN esa celda muestra `"—"`

#### Scenario: modo oscuro
- GIVEN `prefers-color-scheme: dark`
- WHEN se renderizan 3 series
- THEN usan los valores oscuros de `--series-1..3` (verificación manual)

#### Scenario: avisos visibles
- GIVEN un modelo con `warnings:[{code:"partial_sample",severity:"warn",...}]`
- WHEN se renderiza
- THEN el texto del aviso aparece bajo el gráfico dentro de `.chart-warning.warn`

#### Scenario: pestaña oculta
- GIVEN `active === false`
- WHEN la vista Datos está en `hidden`
- THEN no se monta `ResponsiveContainer` (evita ancho 0): `shouldMountChart({active:false,phase:"ok",hasRun:true}) === false`

#### Scenario: `shouldMountChart`
- GIVEN las combinaciones `{active:true,phase:"ok",hasRun:true}`, `{active:true,phase:"loading",hasRun:true}`, `{active:true,phase:"ok",hasRun:false}` y `{active:false,phase:"ok",hasRun:true}`
- WHEN se evalúa `shouldMountChart`
- THEN `true`, `false`, `false`, `false`

---

### Requirement: WBU-10 Avisos y fuentes degradadas siempre visibles

Cada tarjeta de widget MUST mostrar bajo el gráfico: (1) los `warnings` del `ChartModel` (los dibuja `ChartView`) **y** los avisos de ejecución de `WidgetRun.warnings` que el modelo no incluye (fuente que falló con su mensaje, stub, sin filas, `non_additive_agg`, `finer_than_source`, `dropped_no_key`, `utc_bucket_shift`, fuente obsoleta), que la tarjeta dibuja con `WarningsList` a partir de `extraRunWarnings(run)` (`web/src/lib/warnings.ts`: `run.warnings` menos los de `run.model.warnings` —descontados una vez por ocurrencia—, sin repetidos exactos y con `warn` antes que `info`; así ningún aviso se pierde ni se duplica; CODE-REVIEW ALTO-01), (2) por cada fuente con `state` distinto de `ok` una línea/chip `<alias>: <texto>` (`sourceChip` de `web/src/lib/sourcePicker.ts`) con estos textos EXACTOS: `failed` → `falló`, `stub` → `todavía no implementada`, `empty` y `not_found` → `sin filas`, `data_error` → `devolvió un error`, `obsolete` → `obsoleta` (`ok` → ningún chip), y (3) `Actualizado hh:mm` (`es-MX`, 2 dígitos) con la hora de la última ejecución. Una fuente `partial` MUST mostrar el badge `muestra parcial`. Un widget con rango personalizado MUST mostrar además `Rango fijo: dd/mm/aaaa – dd/mm/aaaa`. Ninguna fuente degradada MUST ocultar silenciosamente los datos de las demás.

#### Scenario: muestra parcial
- GIVEN una fuente con `partial:true`
- WHEN se renderiza la tarjeta
- THEN se ve el badge "muestra parcial" y el aviso `partial_sample`

#### Scenario: stub en el cruce
- GIVEN una fuente `stub` y otra `ok`
- WHEN se renderiza
- THEN el gráfico muestra la `ok`, el chip "a: todavía no implementada" y la línea "La fuente a todavía no está implementada."

#### Scenario: `extraRunWarnings` no duplica ni pierde
- GIVEN un `run` con `model.warnings = [W1]` y `run.warnings = [Sf, W1, Sf]` (donde `Sf` es un `source_failed` repetido)
- WHEN `extraRunWarnings(run)`
- THEN `[Sf]` (se descuenta `W1`, que ya dibuja el gráfico, y se quita el repetido exacto); con `run.warnings` de `warn` e `info` mezclados, los `warn` van primero

#### Scenario: textos de los chips
- GIVEN estados `failed`, `stub`, `empty`, `not_found`, `data_error`, `obsolete`, `ok`
- WHEN `sourceChip(estado)`
- THEN `"falló"`, `"todavía no implementada"`, `"sin filas"`, `"sin filas"`, `"devolvió un error"`, `"obsoleta"`, `null`

---

### Requirement: WBU-11 Layout y orden

Cada widget tiene `layout.order` (≥0) y `layout.span` (`1|2`); la grilla ordena por `order` asc y respeta `span` (`2` ocupa el ancho de dos columnas). Mover un widget arriba/abajo MUST intercambiar `order` con el vecino y persistir con `update`; si hay `order` duplicados (el servidor solo exige entero ≥ 0, p. ej. un tablero creado por API), `moveWidget` MUST renumerar primero 0..n-1 según el orden visual (desempate por posición en el arreglo) y recién ahí intercambiar, de modo que el movimiento siempre tenga efecto (CODE-REVIEW BAJO-03). La grilla reutiliza `.widgets` (`minmax(380px,1fr)`); no hay drag & drop.

#### Scenario: subir un widget
- GIVEN widgets con `order` 0,1,2 y se sube el de `order 2`
- WHEN se guarda
- THEN su `order` pasa a 1 y el vecino a 2

#### Scenario: `order` duplicados
- GIVEN tres widgets con `order` 0, 0, 0 y se sube el tercero
- WHEN `moveWidget(ws, id3, "up")`
- THEN los `order` quedan distintos y el tercero pasa a la posición 1 del orden visual

#### Scenario: span 2
- GIVEN `layout.span === 2`
- WHEN se renderiza
- THEN la tarjeta tiene la clase `span-2` (ocupa dos columnas)

---

### Requirement: WBU-12 Criterios de aceptación manual (L5) con Thomas

La verificación de L5 se hace en `npm run dev:web` con Thomas e incluye: (a) crear un tablero; (b) crear un widget que cruza ≥3 fuentes por día y otro por dimensión en <2 min; (c) recargar y verlo persistido, y verlo desde otro navegador con el mismo token; (d) una edición concurrente produce el banner 409; (e) tools STUB/opacas no seleccionables; (f) una fuente que falla no rompe el resto; (g) sin pantalla en blanco al cambiar de pestañas (Datos ↔ Chat) y el gráfico se ve sin 0×0; (h) los 14 widgets fijos sin regresión; (i) `npm test` y `npm run typecheck` verdes (NO se corre `build`); (j) modo oscuro del sistema (`prefers-color-scheme: dark`) → paleta oscura `--series-1..8` y controles legibles; (k) huecos `null` sin línea/barra (nunca 0); (l) avisos visibles (`partial_sample`, `tz_mismatch`, fuente que falló con su mensaje, etc.). Los ítems (j)–(l) los agregó `tasks.md` L5-15 y esta spec se alinea con él (CODE-REVIEW/verify-report).

#### Scenario: checklist ejecutado
- GIVEN L5 terminado
- WHEN Thomas recorre (a)–(l)
- THEN todos los ítems se marcan OK antes de mergear

---

### Requirement: WBU-13 Rango personalizado (fechas fijas)

El editor MUST ofrecer, además de 1, 7 y 30 días, la opción **«Personalizado…»** en el selector de rango (`RANGE_PRESETS`, valor `custom`). Al elegirla, el widget pasa a `range:{kind:"absolute",from,to}` (BRD-09) con un valor por defecto de los últimos 7 días terminando HOY en CDMX (`defaultAbsoluteRange`: `to = todayCdmx(now)`, `from = to − 6 días`); si ya era absoluto se conserva. Un widget con `range:{kind:"relative"}` y días que no son preset (p. ej. 14, de un tablero hecho por API) se muestra como una opción propia (`custom-relative`, texto `Últimos N días`) para no perder el valor. Elegir un preset vuelve a `kind:"relative"`.

Módulos puros (con test): `server/src/dateRange.ts` (compartido, sin dependencias de Node) y `web/src/lib/dateRange.ts`:
- `isRealDay(s)`: fecha de calendario real `AAAA-MM-DD` (vuelta por `Date.UTC`); `validateAbsoluteRange(from,to)` devuelve el mensaje en español o `null` (reglas de BRD-09: `from <= to`, máximo 90 días inclusive, `MAX_ABSOLUTE_DAYS = 90`).
- `validateRange(range, now)` (web): igual que el servidor, MÁS que «Hasta» no sea futura: `"La fecha «Hasta» no puede ser futura."` (se compara con `todayCdmx(now)`). El servidor NO impone esta regla (un widget hecho por API puede tener `to` futuro).
- Huso: **CDMX UTC-6 fijo, sin horario de verano**. `todayCdmx(now)` = fecha de `now − 6 h`. `absoluteToRange({from,to})` devuelve `{from: 00:00 CDMX del día from, to: 00:00 CDMX del día SIGUIENTE a to}` en ISO UTC; es decir `from = <from>T06:00:00.000Z` y `to = <to + 1 día>T06:00:00.000Z` (**`to` exclusivo**; el día «Hasta» entra completo). Es determinista (no depende de `now`), así que dos ejecuciones producen los mismos args y la caché de lecturas (TCT-05) pega.
- `resolveRange(range, now)`: `absolute` → `absoluteToRange`; `relative` → `roundedRange(days, now)` (TCT-06).
- `dateInputBounds(range, now)`: `min`/`max` de los `<input type="date">` para que no se pueda armar un rango de más de 90 días ni un «Hasta» posterior a hoy.
- `formatRangeLabel(range)`: `dd/mm/aaaa – dd/mm/aaaa` (absoluto), `Últimas 24 h` (1 día) o `Últimos N días`.

La UI MUST: mostrar los campos «Desde» y «Hasta» (`type="date"`) con sus ayudas (WBU-15), la nota `El widget queda fijo en estas fechas; no se actualiza con el paso del tiempo.`, el rango elegido (`Rango elegido: …`) o el error de `validateRange` (`role="alert"`, `aria-invalid`), y MUST deshabilitar "Guardar widget" mientras `validateRange` devuelva error. La tarjeta del widget MUST mostrar `Rango fijo: dd/mm/aaaa – dd/mm/aaaa` para rangos absolutos.

#### Scenario: conversión a instantes CDMX
- GIVEN `range = {kind:"absolute", from:"2026-10-01", to:"2026-10-07"}`
- WHEN `absoluteToRange(range)`
- THEN `{ from:"2026-10-01T06:00:00.000Z", to:"2026-10-08T06:00:00.000Z" }`

#### Scenario: un solo día y cruce de mes
- GIVEN `from === to === "2026-10-31"`
- WHEN `absoluteToRange`
- THEN `{ from:"2026-10-31T06:00:00.000Z", to:"2026-11-01T06:00:00.000Z" }`

#### Scenario: UTC-6 fijo en verano
- GIVEN `from:"2026-07-15"`, `to:"2026-07-15"`
- WHEN `absoluteToRange`
- THEN `from` sigue siendo `…T06:00:00.000Z` (no hay horario de verano)

#### Scenario: «Hasta» futura
- GIVEN `now = 2026-10-30T12:00:00Z` (hoy en CDMX = 2026-10-30) y `range.to = "2026-10-31"`
- WHEN `validateRange(range, now)`
- THEN `"La fecha «Hasta» no puede ser futura."`; y con `to:"2026-10-30"` es válido

#### Scenario: más de 90 días o `from > to`
- GIVEN un rango de 91 días y otro con `from` posterior a `to`
- WHEN `validateRange`
- THEN `"El rango no puede superar 90 días."` y `"La fecha «Desde» no puede ser posterior a «Hasta»."`; el botón "Guardar widget" queda deshabilitado

#### Scenario: elegir «Personalizado…»
- GIVEN un widget relativo de 7 días y `now = 2026-10-30T12:00:00Z`
- WHEN `rangeFromSelect("custom", now)`
- THEN `{kind:"absolute", from:"2026-10-24", to:"2026-10-30"}`; y `rangeFromSelect("30", now)` → `{kind:"relative", days:30}`

#### Scenario: límites de los campos de fecha
- GIVEN `from:"2026-10-01"` y `now = 2026-10-30T12:00:00Z`
- WHEN `dateInputBounds`
- THEN `to.max` es el menor entre `from + 89 días` y `2026-10-30`, y `to.min === from`

---

### Requirement: WBU-14 Nombres legibles de tools y dominios

La UI MUST mostrar nombres en lenguaje de negocio (español) en vez de nombres técnicos, sin cambiar los identificadores internos (`tool`, `domain`) que se persisten. `web/src/lib/toolLabels.ts` MUST exportar `DOMAIN_LABELS`, `TOOL_TITLES`, `domainLabel(domain)` y `toolLabel(tool)`:
- `toolLabel(tool: {name, title?})` resuelve en este orden: (1) `tool.title` del catálogo (`ToolInfo.title`, TCT-01, `trim()`; manda el MCP), (2) el diccionario `TOOL_TITLES[name]`, (3) un respaldo legible: el nombre sin el prefijo de dominio (`<dominio>__`), con `_` por espacios y primera letra en mayúscula.
- `domainLabel(domain)`: `DOMAIN_LABELS[domain]` (p. ej. `conversations` → "Conversaciones", `handoff` → "Derivaciones a humano", `obs` → "Métricas y monitoreo") o, si no está, el dominio humanizado (mismo respaldo).
- Ambas funciones MUST consultar los diccionarios con `Object.hasOwn` (un nombre como `constructor` o `toString` NO debe devolver una función; CODE-REVIEW BAJO-01). `humanizeKey` (`format.ts`) aplica la misma regla.
- `TOOL_TITLES` MUST cubrir las 82 lecturas y las 13 escrituras del catálogo actual, sin jerga técnica, sin títulos vacíos ni repetidos; todo dominio de una tool tiene etiqueta. Hasta que el MCP publique `title` en `main` (rama `feat/dashboard-contracts`, ver MTR-01), el diccionario es la fuente de verdad en la SPA; `openspec/changes/widget-builder-ux/tool-titles.json` es su copia para poner `title` en el MCP y un test verifica que no divergen.

El `SourcePicker` MUST mostrar las tools por `toolLabel` agrupadas con `<optgroup label={domainLabel}>`, dejando el nombre técnico accesible (atributo `title` de cada opción y una línea `Nombre técnico: <code>…</code>` de la tool elegida), y las no disponibles con `<strong>toolLabel</strong>: <motivo>`. `groupTools(tools, query)` (`web/src/lib/sourcePicker.ts`) MUST buscar sin distinguir mayúsculas ni acentos (normalización NFD) por la etiqueta legible, el dominio crudo y el legible, el nombre técnico y la descripción; el `title` del MCP manda sobre el diccionario en la búsqueda; el orden es estable por nombre; las listas "disponibles" y "no disponibles" se filtran con la misma consulta. Sin coincidencias se muestra `Ningún dato coincide con «<consulta>». Probá con otra palabra.`

#### Scenario: precedencia de la etiqueta
- GIVEN `{name:"crm__owners_list", title:"Responsables"}`, `{name:"crm__owners_list"}` y `{name:"obs__nueva_metrica"}`
- WHEN `toolLabel`
- THEN `"Responsables"`, `"Asesores (lista)"` (diccionario) y `"Nueva metrica"` (respaldo legible: sin prefijo, `_`→espacio, capitalizado)

#### Scenario: dominio
- GIVEN `domainLabel("handoff")` y `domainLabel("dominio_nuevo")`
- WHEN se evalúan
- THEN `"Derivaciones a humano"` y `"Dominio nuevo"`

#### Scenario: nombres del prototipo
- GIVEN `toolLabel({name:"constructor"})`, `domainLabel("toString")`
- WHEN se evalúan
- THEN devuelven strings (nunca una función)

#### Scenario: búsqueda por etiqueta, dominio y nombre técnico
- GIVEN un catálogo con `obs__metrics_handoff_rate` ("Tasa de derivación a humano") y `crm__deals_list` ("Negocios (lista)")
- WHEN `groupTools(tools, "derivacion")`, `groupTools(tools, "CRM")` y `groupTools(tools, "deals_list")`
- THEN la primera devuelve la de `obs` (sin acento), la segunda la de `crm` (dominio) y la tercera la de `crm` (nombre técnico)

#### Scenario: el diccionario cubre el catálogo
- GIVEN las 82 lecturas y las 13 escrituras del MCP
- WHEN corre el test de `toolLabels`
- THEN cada una tiene título no vacío y distinto, y cada dominio tiene etiqueta

---

### Requirement: WBU-15 Ayudas de campo y mensajes comprensibles en el editor

El editor MUST explicar cada campo con lenguaje de negocio (voseo rioplatense, 1-2 frases con ejemplo) y sin exponer valores internos. Todo texto fijo vive en `web/src/lib/fieldHelp.ts` (puro, con test) y los `.tsx` solo lo cablean:
- `FIELD_HELP: Record<string, {label, hint}>` con una entrada (etiqueta + ayuda no vacías) por cada campo de `WidgetEditor` y `SourceEditor` (secciones `section.general|key|sources`; `widget.title|chart|range|rangeFrom|rangeTo|span`; `key.kind|grain|by`; `source.tool|search|rowSet|keyPath|unpivot|measures|measureColumn|measureAgg|measureLabel|args`). El componente `Hint` muestra el texto bajo el campo y el control lo enlaza con `aria-describedby={helpId(field, suffix)}` (`helpId` devuelve un id estable, apto para `aria-describedby`: `help-<campo con "-">[-<sufijo>]`).
- **Guía de 3 pasos** (`INTRO_TITLE` "¿Cómo se arma un widget?", `INTRO_STEPS`): (1) elegir de dónde salen los datos (Fuentes), (2) elegir cómo se cruzan (Llave del cruce), (3) elegir cómo se dibuja (tipo de gráfico y rango). Se muestra en un `<details>` que se abre solo en widgets nuevos (sin fuentes) y queda plegado al editar uno existente.
- **Etiquetas de tipos de gráfico** (`CHART_OPTIONS`): `bar` "Barras", `line` "Líneas", `pie` "Torta", `table` "Tabla", cada una con una línea de cuándo conviene (`hint`). **Etiquetas de agregaciones** (`AGG_OPTIONS`): `sum` "Suma", `avg` "Promedio", `count` "Cantidad", `min` "Mínimo", `max` "Máximo", `count_distinct` "Valores distintos", con su ayuda; también granos (`hour` "Hora", `day` "Día", `week` "Semana"), cruce (`time` "Tiempo", `dimension` "Dimensión") y ancho (`1` "Normal", `2` "Doble"). Los valores internos (`avg`, `count_distinct`, `dimension`…) NO se muestran al usuario. `chartLabel(c)` y `aggLabel(a)` devuelven la etiqueta (o el valor si no la conocen).
- Textos fijos: `EMPTY_SOURCES` ("Todavía no hay fuentes. Agregá la primera y elegí qué datos querés mostrar."), `NO_ISSUES` ("Todo en orden: ya podés guardar el widget.") y `RANGE_FIXED_NOTE` (WBU-13).
- **Mensajes de validación sin prefijos internos:** `validateWidget` produce mensajes de usuario («Los datos «<nombre legible>» no están en el catálogo.») y el editor los muestra con `formatIssue(issue, widget)` (`web/src/lib/issueLabels.ts`) como `"<Etiqueta>: <mensaje>"`, donde `issuePathLabel(path, widget)` convierte el path interno (`sources.0.tool`, `sources[0].measures.1`) en una etiqueta humana: nivel widget `sources`→"Fuentes", `key`→"Llave del cruce", `range`→"Rango", `chart`→"Tipo de gráfico", `title`→"Título", `layout`→"Ancho"; por fuente `Fuente <ALIAS en mayúscula>` (o, sin `widget` o con índice sin alias, la letra por posición A–F) + ` · ` + campo (`tool`→"Datos", `rowSet`→"Conjunto de filas", `keyPath`→"Columna llave", `args`→"Parámetros", `unpivot`→"Despivotar", `alias`→"Alias", `measures`→"Medida N" con N base 1). Un path que no reconoce devuelve `null` y `formatIssue` deja SOLO el mensaje (no inventa etiquetas). `dimensionLabel(name)` muestra la dimensión interna `metrica` como "Nombre de la métrica" y el resto con `humanizeKey`; el valor persistido NO cambia.

#### Scenario: cada campo tiene ayuda
- GIVEN `FIELD_HELP`
- WHEN corre el test de `fieldHelp`
- THEN todo campo registrado tiene `label` y `hint` no vacíos y están todos los campos usados por `WidgetEditor`/`SourceEditor`

#### Scenario: tipos de gráfico y agregaciones en español
- GIVEN `chartLabel("pie")`, `aggLabel("count_distinct")` y `aggLabel("desconocida" as never)`
- WHEN se evalúan
- THEN `"Torta"`, `"Valores distintos"` y `"desconocida"`

#### Scenario: guía de tres pasos
- GIVEN `INTRO_STEPS`
- WHEN se lee
- THEN tiene exactamente 3 pasos, numerados 1-3, sobre Fuentes, Llave del cruce y tipo de gráfico/rango

#### Scenario: `issuePathLabel`
- GIVEN `issuePathLabel("sources.0.measures.1", {sources:[{alias:"b",…}]})`, `issuePathLabel("range")`, `issuePathLabel("algo.raro")`
- WHEN se evalúan
- THEN `"Fuente B · Medida 2"`, `"Rango"` y `null`

#### Scenario: `formatIssue`
- GIVEN `{path:"sources.0.tool", message:"Los datos «Tasa» no están en el catálogo."}` y `{path:"algo.raro", message:"X"}`
- WHEN `formatIssue`
- THEN `"Fuente A · Datos: Los datos «Tasa» no están en el catálogo."` y `"X"`

#### Scenario: etiqueta de la dimensión interna
- GIVEN `dimensionLabel("metrica")` y `dimensionLabel("etapa_detalle")`
- WHEN se evalúan
- THEN `"Nombre de la métrica"` y `"Etapa detalle"`

---

## Matriz de trazabilidad (requisito → lote)

| Requisito | L0 | L1 | L2 | L3 | L4 | L5 | L6 |
|---|---|---|---|---|---|---|---|
| WBU-01 Recharts/Vite | | | | | | X | |
| WBU-02 sub-vista aditiva | | | | | | X | |
| WBU-03 `boardsApi`/`callToolForWidget` | | | | | usa rutas | X | |
| WBU-04 CRUD de tableros | | | | | usa rutas | X | |
| WBU-05 conflicto 409 | | | | | usa 409 | X | |
| WBU-06 `SourcePicker` | | | usa `outputSchema` | usa `contractState` | | X | |
| WBU-07 editor / `widgetDraft` | | | | usa pipeline | | X | |
| WBU-08 ejecución perezosa | | | | usa `runWidget` | | X | |
| WBU-09 `ChartView` | | | | usa `ChartModel` | | X | |
| WBU-10 avisos | | | | usa `Warning` | | X | |
| WBU-11 layout | | | | | | X | |
| WBU-12 aceptación manual | | | | | | X | |
| WBU-13 rango personalizado | | | | | usa BRD-09 | agregado post-L5 (commit `e68034e`) | |
| WBU-14 nombres legibles de tools y dominios | | | usa `ToolInfo.title` (TCT-01) | | | agregado post-L5 | |
| WBU-15 ayudas de campo y mensajes | | | | usa `validateWidget` | | agregado post-L5 | |

## Riesgos y notas

- `widgetDraft.ts` y `boardsApi` no figuran en la lista de la propuesta (§7); se agregan a L5 para mantener los componentes finos.
- No hay sugerencia automática de tipo de gráfico: el usuario lo elige (decisión de alcance; evita heurística).
- Las 5 rutas de `boardsApi` dependen de que L4 esté mergeado; si no, L5 se prueba contra el store en memoria.
- WBU-13, WBU-14 y WBU-15 documentan capacidades que se construyeron después de la spec original (rango personalizado, nombres legibles y ayudas de campo) y que el verify-report señaló como "cambios fuera de la spec". El commit del rango personalizado es `e68034e`.
- Nombres de CSS/UI reales (R-46): sub-pestañas `.subnav` ("Widgets fijos" / "Mis tableros"), `.chart-box` (contenedor del gráfico), `.chart-warnings` / `.chart-warning warn|info`, `.span-2`, `.banner.bad`, `.hint`, `.note`.
