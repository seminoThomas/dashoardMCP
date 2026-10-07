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
| `web/src/lib/api.ts` | modificar | helpers de boards |
| `web/src/lib/widgetDraft.ts` | nuevo (puro, con test) | Operaciones sobre el borrador del widget |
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

`DataView` MUST mostrar dos sub-pestañas (`role="tablist"`): **"Widgets fijos"** (el contenido actual, sin cambios y por defecto) y **"Mis tableros"** (`<BoardsView catalog={catalog} active={active && sub === "boards"} />`). La última sub-pestaña elegida MAY recordarse en `localStorage` bajo `anepsa-data-sub` (cada acceso envuelto en `try/catch`; si falla, default "Widgets fijos"). Los 14 widgets existentes (`WIDGETS`, `WidgetBody`, `toView`) MUST seguir funcionando igual.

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
- THEN `DataView` recibe `active={false}` (los gráficos no se montan)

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
export function callToolForWidget(tool: string, args: Record<string, unknown>): Promise<ToolResult>;
```

`callToolForWidget` MUST hacer `POST /api/tools/${tool}/call` con `{ args }`; respuesta `{status:"ok",result}` → `result`; `{status:"approval_required"}` (HTTP 202) → `{ok:false,error:"La tool requiere aprobación: no se puede usar en un widget"}`; `ApiError` (incl. 404/502) → `{ok:false,error:<message>}`. NO lanza. El `encodeURIComponent` del `id`/`tool` MUST aplicarse.

#### Scenario: 409 expone el tablero actual
- GIVEN el servidor responde 409 `{error:"version_conflict",board:{...}}` a `update`
- WHEN el llamador captura el `ApiError`
- THEN `err.status === 409` y `(err.body as any).board.version` es la versión del servidor

#### Scenario: aprobación requerida
- GIVEN `POST /api/tools/x__y/call` responde 202 `{status:"approval_required",approval:{...}}`
- WHEN `callToolForWidget("x__y",{})`
- THEN `{ok:false,error:"La tool requiere aprobación: no se puede usar en un widget"}`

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

`SourcePicker` MUST listar las tools del catálogo agrupadas por `domain`, con un campo de búsqueda por nombre/descripción. Para cada tool usa `contractState(info)` (WDP-02): las `buildable` se pueden elegir; las demás se muestran **deshabilitadas** dentro de un `<details>` "No disponibles (N)" con el motivo (`message`) al lado. Las tools de escritura NUNCA son elegibles. NO se agrega ninguna lista hardcodeada de tools: una tool nueva del MCP con `outputSchema` MUST aparecer sin cambios en el Dashboard. Si el catálogo está `stale`, mostrar `.note` "Catálogo desactualizado: el MCP no respondió."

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
export function defaultKeyFor(rs: RowSet): WidgetKey | null;                  // time si el row set tiene llave/columna time (grain: col.grain ?? "day"); si no dimension con by = primera columna dimension; si no null
export function isSaveable(w: WidgetInput): boolean;                          // título no vacío, ≥1 fuente, cada fuente con ≥1 medida
```

Reglas del editor (los `.tsx` solo cablean): el rango ofrece 1, 7, 30 días; el grano ofrece `hour`/`day`/`week` (si `key.kind==="time"`); la llave dimension se escribe/elige entre las columnas `dimension` de las fuentes; cada fuente muestra sus row sets (`extractRowSets`) en un `<select>` (etiqueta `label`), sus columnas `measure` con un `<select>` de agregación limitado a `allowedAggs(col)`, y —si el row set es `record`— un checkbox "Despivotar medidas (una barra por medida)" que activa `unpivot`; si `x-requires-one-of` o `inputSchema.required` exigen args, el editor MUST mostrar los campos con `fieldsFromSchema`/`ToolForm` existentes y guardar sus valores en `source.args` (sin `from`/`to`). Columnas con `pii:true` se marcan con "datos personales" y elegirlas como llave muestra el aviso `pii_dimension` de `validateWidget`. El editor MUST correr `validateWidget` en vivo y deshabilitar "Guardar widget" si hay `error`; los `warning` se muestran sin bloquear. Máximo 6 fuentes: el botón "Agregar fuente" se deshabilita con `title="Máximo 6 fuentes por widget"`.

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

#### Scenario: PII
- GIVEN la columna `telefono.pii === true` elegida como llave
- WHEN `validateWidget`
- THEN aparece el warning `pii_dimension` y "Guardar widget" sigue habilitado

---

### Requirement: WBU-08 Ejecución de widgets: carga perezosa, concurrencia y anti-carrera

Los widgets de un tablero MUST ejecutarse SOLO cuando `BoardsView` está activo (`active === true`) y el tablero está seleccionado; con `active === false` NO se dispara ninguna llamada. La ejecución usa `runWidget(widget, { catalog: catalog.tools, callTool: callToolForWidget })` y `mapWithLimit(widgets, 2, ...)` (máximo 2 widgets simultáneos; las N fuentes de cada widget van en paralelo). Cada tarjeta mantiene `{phase:"idle"|"loading"|"ok"|"error", run?, at?}` y descarta respuestas viejas con un `requestId` incremental (patrón de `WidgetCard`). Botón "Actualizar" por widget y "Actualizar todo". Un widget con `validateWidget(...).obsolete === true` NO se ejecuta: muestra el aviso "Este widget quedó obsoleto: la tool o su contrato cambiaron. Editalo o borralo." (sin romper el tablero).

#### Scenario: pestaña oculta
- GIVEN `active === false`
- WHEN el tablero está cargado
- THEN `callToolForWidget` no se invoca

#### Scenario: concurrencia
- GIVEN un tablero con 5 widgets
- WHEN se activa la sub-vista
- THEN nunca hay más de 2 widgets en `loading` a la vez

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
El contenedor MUST tener `min-width: 280px; height: 280px` y `ResponsiveContainer width="100%" height="100%" minWidth={280}`; el gráfico MUST montarse solo si `BoardsView` está activo (evita 0×0 en `hidden`). Barras/líneas con color + forma/patrón accesible: cada serie tiene `<Legend>`; los datos son legibles también en `table`.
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
- THEN no se monta `ResponsiveContainer` (evita ancho 0)

---

### Requirement: WBU-10 Avisos y fuentes degradadas siempre visibles

Cada tarjeta de widget MUST mostrar bajo el gráfico: (1) los `warnings` del `ChartModel`, (2) por cada fuente con `state` distinto de `ok` una línea con el estado (`failed` "falló", `stub` "todavía no implementada", `empty`/`not_found` "sin filas", `data_error` "devolvió un error", `obsolete` "obsoleta"), y (3) `Actualizado hh:mm` con el `fetchedAt`. Una fuente `partial` MUST mostrar el badge "muestra parcial". Ninguna fuente degradada MUST ocultar silenciosamente los datos de las demás.

#### Scenario: muestra parcial
- GIVEN una fuente con `partial:true`
- WHEN se renderiza la tarjeta
- THEN se ve el badge "muestra parcial" y el aviso `partial_sample`

#### Scenario: stub en el cruce
- GIVEN una fuente `stub` y otra `ok`
- WHEN se renderiza
- THEN el gráfico muestra la `ok` y la línea "La fuente a todavía no está implementada."

---

### Requirement: WBU-11 Layout y orden

Cada widget tiene `layout.order` (≥0) y `layout.span` (`1|2`); la grilla ordena por `order` asc y respeta `span` (`2` ocupa el ancho de dos columnas). Mover un widget arriba/abajo MUST intercambiar `order` con el vecino y persistir con `update`. La grilla reutiliza `.widgets` (`minmax(380px,1fr)`); no hay drag & drop.

#### Scenario: subir un widget
- GIVEN widgets con `order` 0,1,2 y se sube el de `order 2`
- WHEN se guarda
- THEN su `order` pasa a 1 y el vecino a 2

#### Scenario: span 2
- GIVEN `layout.span === 2`
- WHEN se renderiza
- THEN la tarjeta tiene la clase `span-2` (ocupa dos columnas)

---

### Requirement: WBU-12 Criterios de aceptación manual (L5) con Thomas

La verificación de L5 se hace en `npm run dev:web` con Thomas e incluye: (a) crear un tablero; (b) crear un widget que cruza ≥3 fuentes por día y otro por dimensión en <2 min; (c) recargar y verlo persistido, y verlo desde otro navegador con el mismo token; (d) una edición concurrente produce el banner 409; (e) tools STUB/opacas no seleccionables; (f) una fuente que falla no rompe el resto; (g) sin pantalla en blanco al cambiar de pestañas; (h) los 14 widgets fijos sin regresión; (i) `npm test` y `npm run typecheck` verdes (NO se corre `build`).

#### Scenario: checklist ejecutado
- GIVEN L5 terminado
- WHEN Thomas recorre (a)–(i)
- THEN todos los ítems se marcan OK antes de mergear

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

## Riesgos y notas

- `widgetDraft.ts` y `boardsApi` no figuran en la lista de la propuesta (§7); se agregan a L5 para mantener los componentes finos.
- No hay sugerencia automática de tipo de gráfico: el usuario lo elige (decisión de alcance; evita heurística).
- Las 5 rutas de `boardsApi` dependen de que L4 esté mergeado; si no, L5 se prueba contra el store en memoria.
