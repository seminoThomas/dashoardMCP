# board-persistence — Especificación (capability NUEVA, Dashboard server + tipos compartidos)

## Propósito

Persistir **tableros compartidos** (config de widgets, nunca datos de clientes) en un único `boards.json` del servidor del Dashboard, con escritura atómica, control optimista de concurrencia y rutas `/api/boards*` autenticadas.

Repo: `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`. Lote: L4 (servidor, paralelo a L3). Tests con `node:test` + `node:assert/strict`, en `server/src/*.test.ts` (el glob de `npm test` los recoge). Imports del servidor con extensión `.js`.

## Archivos

| Archivo | Rol |
|---|---|
| `server/src/boardSchema.ts` (nuevo) | Zod (v3, `import { z } from "zod"`) + tipos; reexporta `LIMITS`. **Puro: SIN imports `node:*`**; el front lo importa solo como tipos |
| `server/src/boardLimits.ts` (nuevo) | Constantes `LIMITS`, **sin imports** (R-26): la UI las importa en runtime desde acá sin arrastrar zod |
| `server/src/dateRange.ts` (nuevo) | Validación pura de rangos absolutos `AAAA-MM-DD` (BRD-09); compartida con la SPA, sin dependencias de Node |
| `server/src/boardStore.ts` (nuevo) | Interfaz `BoardStore`, `createMemoryBoardStore`, `openFileBoardStore` |
| `server/src/app.ts` | Rutas `/api/boards*`; `AppDeps.boards?: BoardStore` |
| `server/src/config.ts`, `server/src/index.ts` | `dataDir` |
| `web/src/lib/boardTypes.ts` (nuevo) | `export type { ... } from "../../../server/src/boardSchema"` (solo tipos) |
| `.gitignore`, `env.example`, `README.md` | `data/`, `DASHBOARD_DATA_DIR`, documentación |

## Modelo de datos (`boardSchema.ts`)

```ts
export const LIMITS = {
  maxBoards: 100, maxWidgetsPerBoard: 50, maxSourcesPerWidget: 6, maxMeasuresPerSource: 12,
  maxNameLen: 80, maxTitleLen: 120, maxLabelLen: 80, maxArgsBytes: 4096, maxBodyBytes: 262_144,
} as const;

export type ChartType = "bar" | "line" | "pie" | "table";
export type AggName = "sum" | "avg" | "count" | "min" | "max" | "count_distinct";
export type GrainName = "hour" | "day" | "week";
export type MeasureSpec = { path: string; agg: AggName; label?: string };   // path "*" solo con agg "count"
export type SourceSpec = {
  alias: string;                 // ^[a-z][a-z0-9_]{0,11}$ , único por widget
  tool: string;                  // ^[a-z0-9]+__[a-z0-9_]+$
  args: Record<string, unknown>; // sin claves "from"/"to"; JSON.stringify(args).length <= maxArgsBytes
  rowSet: string;                // ^data(\.[A-Za-z0-9_]+)*$  (ruta derivada de x-rows; "data" = el propio data)
  keyPath?: string;              // columna de esta fuente que actúa como llave (si falta, se resuelve por nombre/rol)
  unpivot?: boolean;             // solo row sets kind "record" (ver WDP-03)
  measures: MeasureSpec[];       // 1..maxMeasuresPerSource, `path` único por fuente
};
export type WidgetKey = { kind: "time"; grain: GrainName } | { kind: "dimension"; by: string };  // by: 1..60 chars
export type WidgetConfig = {
  id: string;                    // ^w_[0-9a-f]{8}$
  title: string;                 // 1..maxTitleLen
  chart: ChartType;
  range:                         // ver BRD-09 para el rango absoluto
    | { kind: "relative"; days: number }                 // entero 1..90
    | { kind: "absolute"; from: string; to: string };    // "AAAA-MM-DD" reales, from <= to, máx. 90 días inclusive
  key: WidgetKey;
  sources: SourceSpec[];         // 1..maxSourcesPerWidget
  layout: { order: number; span: 1 | 2 };      // order entero >= 0
};
export type Board = { id: string; name: string; version: number; createdAt: string; updatedAt: string; widgets: WidgetConfig[] };
export type BoardSummary = { id: string; name: string; version: number; updatedAt: string; widgetCount: number };
export type BoardsFile = { schemaVersion: 1; boards: Board[] };
export type WidgetInput = Omit<WidgetConfig, "id"> & { id?: string };
export type BoardInput = { name: string; widgets: WidgetInput[] };   // name 1..maxNameLen
```

Exportar: `boardInputSchema`, `boardsFileSchema`, `widgetInputSchema` (zod). `createdAt`/`updatedAt` son ISO UTC (`new Date(ms).toISOString()`).

---

## Requirements

### Requirement: BRD-01 Validación y límites del formato

`boardInputSchema` MUST rechazar: más de 50 widgets, más de 6 fuentes por widget, más de 12 medidas por fuente, strings fuera de rango, `chart` fuera de `bar|line|pie|table`, alias duplicados dentro de un widget, `args` con clave `from` o `to`, `args` con más de 4096 caracteres serializados, `rowSet` que no matchee `^data(\.[A-Za-z0-9_]+)*$`, `measures[].path === "*"` con `agg !== "count"`, `unpivot:true` sin `measures`. `range` MUST aceptar `{kind:"relative",days}` (entero 1..90) o `{kind:"absolute",from,to}` (BRD-09). Los strings MUST ser `.trim()`eados antes de medirse. El `id` del widget es opcional en la entrada (`^w_[0-9a-f]{8}$`) y los ids duplicados dentro de un mismo tablero se rechazan (`"id de widget duplicado: <id>"`). **Asignación de ids:** en `PUT` el store MUST conservar los ids de widget que manda el cliente (así editar un widget no lo renombra y los layouts siguen apuntando al mismo `id`) y asignar `w_` + 8 hex solo a los que faltan; en `POST` los ids de widget los asigna SIEMPRE el servidor: un `id` enviado por el cliente al crear un tablero se DESCARTA silenciosamente (no es un error 400: `create` quita el `id` de cada widget antes de asignar `w_`+8 hex; commit `ac331b9`), porque no existe todavía ningún widget del tablero al que referirse.

#### Scenario: board válido mínimo
- GIVEN `{ name:"Operación", widgets:[] }`
- WHEN `boardInputSchema.safeParse`
- THEN `success === true`

#### Scenario: widget con from/to en args
- GIVEN un widget con `sources[0].args = { "from": "2026-10-01T00:00:00Z" }`
- WHEN se valida
- THEN `success === false` y el issue apunta a `widgets.0.sources.0.args` con mensaje `"args no puede incluir from/to: el rango lo define el widget"`

#### Scenario: límite de fuentes
- GIVEN un widget con 7 fuentes
- WHEN se valida
- THEN falla con issue en `widgets.0.sources` (máximo 6)

#### Scenario: alias repetido
- GIVEN dos fuentes con `alias:"a"`
- WHEN se valida
- THEN falla con mensaje `"alias duplicado: a"`

#### Scenario: `*` solo con count
- GIVEN `measures:[{path:"*",agg:"sum"}]`
- WHEN se valida
- THEN falla; con `agg:"count"` valida

#### Scenario: id de widget duplicado
- GIVEN dos widgets con `id:"w_0000000a"` en el mismo tablero
- WHEN se valida
- THEN falla con issue en `widgets.1.id` y mensaje `"id de widget duplicado: w_0000000a"`

#### Scenario: `PUT` conserva los ids del cliente y `POST` no
- GIVEN un tablero con un widget `w_0000000a` y un `PUT` que envía ese widget con su `id` más uno nuevo sin `id`; y un `POST` cuyo widget trae `id:"w_0000000b"`
- WHEN ambos se procesan
- THEN tras el `PUT` el widget original conserva `w_0000000a` y el nuevo recibe un id `^w_[0-9a-f]{8}$` distinto; el `POST` responde 201 (no 400) y su widget NO tiene `w_0000000b` sino un id nuevo asignado por el servidor

#### Scenario: ejemplo completo válido

```json
{ "name": "Operación del bot",
  "widgets": [{
    "title": "Derivación vs. errores por día", "chart": "line",
    "range": { "kind": "relative", "days": 7 },
    "key": { "kind": "time", "grain": "day" },
    "sources": [
      { "alias": "a", "tool": "obs__metrics_handoff_rate", "args": {}, "rowSet": "data.por_dia",
        "measures": [{ "path": "tasa_pct", "agg": "avg", "label": "Tasa de derivación" }] },
      { "alias": "b", "tool": "obs__errors_list", "args": {}, "rowSet": "data.errores", "keyPath": "inicio",
        "measures": [{ "path": "*", "agg": "count", "label": "Errores" }] }
    ],
    "layout": { "order": 0, "span": 1 } }] }
```
- WHEN se valida con `boardInputSchema`
- THEN `success === true`

---

### Requirement: BRD-02 Interfaz `BoardStore` y store en memoria

```ts
export type UpdateResult =
  | { status: "ok"; board: Board }
  | { status: "not_found" }
  | { status: "conflict"; board: Board };           // board = versión actual del servidor
export interface BoardStore {
  list(): Promise<BoardSummary[]>;                  // orden: updatedAt desc, luego name asc
  get(id: string): Promise<Board | null>;
  create(input: BoardInput): Promise<Board>;        // version 1; lanza Error("limit:boards") si ya hay 100
  update(id: string, input: BoardInput, baseVersion: number): Promise<UpdateResult>;
  remove(id: string): Promise<boolean>;             // false si no existía
}
export function createMemoryBoardStore(opts?: { now?: () => number; newId?: () => string }): BoardStore;
```

Reglas: `create` asigna `id` `b_` + 8 hex, `version:1`, `createdAt = updatedAt = now`, ids de widgets `w_`+8 hex (sin colisiones dentro del board; en la ruta `POST` todos los ids de widget los asigna el servidor, ver BRD-01 y BRD-06). `update` conserva los ids de widget presentes en la entrada, asigna `w_`+8 hex a los faltantes (sin colisionar con los usados) y, con `baseVersion === board.version` reemplaza `name` y `widgets` por completo, hace `version += 1` y actualiza `updatedAt`; con `baseVersion !== board.version` devuelve `conflict` con el board actual SIN modificarlo. Las lecturas devuelven copias (mutarlas no afecta el store).

#### Scenario: crear y leer
- GIVEN un store vacío con `now = () => 1_790_000_000_000`
- WHEN `create({name:"A",widgets:[]})` y luego `get(board.id)`
- THEN `board.version === 1`, `id` matchea `^b_[0-9a-f]{8}$`, `createdAt === updatedAt`

#### Scenario: update correcto incrementa versión
- GIVEN un board en `version 1`
- WHEN `update(id, {name:"B",widgets:[]}, 1)`
- THEN `{status:"ok"}` con `board.version === 2` y `name === "B"`

#### Scenario: conflicto
- GIVEN un board en `version 2`
- WHEN `update(id, input, 1)`
- THEN `{status:"conflict", board}` con `board.version === 2` y el board almacenado no cambió

#### Scenario: not_found / remove
- GIVEN un id inexistente
- WHEN `update("b_00000000", input, 1)` y `remove("b_00000000")`
- THEN `{status:"not_found"}` y `false`

#### Scenario: ids de widget generados
- GIVEN un input con dos widgets sin `id`
- WHEN `create`
- THEN ambos reciben ids distintos `^w_[0-9a-f]{8}$`

#### Scenario: límite de tableros
- GIVEN 100 tableros
- WHEN `create` el 101
- THEN rechaza con `Error("limit:boards")`

---

### Requirement: BRD-03 Store en archivo único `boards.json` con escritura atómica

```ts
export type FsOps = {
  readFile(p: string, enc: "utf8"): Promise<string>;
  writeFile(p: string, data: string, enc: "utf8"): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  copyFile(from: string, to: string): Promise<void>;
  rm(p: string, o?: { force?: boolean }): Promise<void>;
  mkdir(p: string, o: { recursive: true }): Promise<unknown>;
  fsync(p: string): Promise<void>;                 // abre el archivo y fuerza el volcado a disco
  readdir(p: string): Promise<string[]>;
};
export function openFileBoardStore(opts: {
  dir: string; now?: () => number; fs?: Partial<FsOps>; sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}): Promise<BoardStore>;
```

Archivos dentro de `dir`: `boards.json` (formato `BoardsFile`, JSON con indentación de 2 espacios), `boards.json.bak`, `boards.json.tmp-<pid>-<rand>`, `boards.corrupt-<epochMs>.json`. Algoritmo de escritura (por cada mutación, ya dentro del mutex): (1) `mkdir(dir,{recursive:true})`; (2) serializar el estado NUEVO (sin mutar aún el estado en memoria); (3) `writeFile(tmp)` y `fsync(tmp)` (a disco ANTES del rename: un corte de luz no deja `boards.json` truncado; CODE-REVIEW BAJO-05); (4) si existe `boards.json`, `copyFile(boards.json → boards.json.bak)` (un `ENOENT` se ignora) **con los mismos reintentos que el `rename`**; (5) `rename(tmp → boards.json)` con reintentos solo ante `code` en `EPERM|EBUSY|EACCES`: **5 intentos con 4 esperas `[20, 40, 80, 160]` ms** (`sleep` inyectable; no hay una 5.ª espera de 320 ms: 5 intentos solo admiten 4 esperas; R-51); (6) recién entonces confirmar el estado nuevo en memoria. Ante cualquier fallo: `rm(tmp,{force:true})` (best effort), el archivo original queda intacto, el estado en memoria NO cambia y la mutación rechaza con el error original. Al abrir, la lectura inicial de `boards.json` también reintenta ante `EPERM|EBUSY|EACCES` (mismas esperas; un `ENOENT` es "archivo ausente") y se borran, best effort, los `boards.json.tmp-*` huérfanos de procesos que murieron a mitad de una escritura (los del pid actual no se tocan; CODE-REVIEW BAJO-06).

#### Scenario: escritura exitosa deja archivo válido y .bak
- GIVEN un directorio temporal (`fs.mkdtemp(path.join(os.tmpdir(), "boards-"))`) con un `boards.json` previo
- WHEN `create(...)`
- THEN `boards.json` parsea con `boardsFileSchema`, existe `boards.json.bak` con el contenido anterior y no queda ningún `*.tmp-*`

#### Scenario: fallo entre tmp y rename
- GIVEN un `fs.rename` inyectado que lanza `Object.assign(new Error("boom"),{code:"EIO"})`
- WHEN `create(...)`
- THEN la promesa rechaza, `boards.json` conserva su contenido anterior byte a byte, `list()` no incluye el board nuevo y no queda archivo tmp

#### Scenario: reintento en Windows
- GIVEN un `rename` que falla 2 veces con `code:"EPERM"` y luego funciona
- WHEN `create(...)`
- THEN resuelve OK, `rename` fue llamado 3 veces y `sleep` recibió `[20, 40]`

#### Scenario: se agotan los reintentos
- GIVEN un `rename` que siempre falla con `EBUSY`
- WHEN `update(...)`
- THEN rechaza tras 5 intentos (`sleep` recibió `[20, 40, 80, 160]`) y el estado en memoria queda sin cambios

#### Scenario: el `copyFile` al `.bak` también reintenta
- GIVEN un `copyFile` que falla 1 vez con `EBUSY` y luego funciona, y un `boards.json` previo
- WHEN `create(...)`
- THEN resuelve OK, `copyFile` fue llamado 2 veces y `sleep` recibió `[20]`

#### Scenario: persiste entre reinicios
- GIVEN un store que creó un board y otro `openFileBoardStore` sobre el MISMO `dir`
- WHEN se abre el segundo y se llama `list()`
- THEN el board creado aparece con su `version`

#### Scenario: directorio inexistente
- GIVEN `dir` que no existe
- WHEN `openFileBoardStore` y luego `create`
- THEN se crea el directorio recursivamente y la escritura funciona

---

### Requirement: BRD-04 Arranque con archivo ausente, corrupto o inválido

Al abrir: si `boards.json` no existe → estado vacío `{schemaVersion:1,boards:[]}` sin crear el archivo hasta la primera mutación. Si existe pero `JSON.parse` falla o `boardsFileSchema.safeParse` falla → renombrarlo a `boards.corrupt-<now()>.json`, loguear UNA línea `"[boards] boards.json inválido; movido a boards.corrupt-<ts>.json y se arranca vacío"` (sin contenido del archivo ni de los issues con datos), y arrancar vacío. NO se restaura el `.bak` automáticamente (recuperación manual documentada en README). Si el `rename` de aparte falla, `openFileBoardStore` MUST rechazar (no arrancar pisando).

**Riesgo conocido (CODE-REVIEW MED-02, aceptado y documentado):** la validación es de TODO el archivo. Basta con que UN solo tablero no pase `boardsFileSchema` para que `boards.json` completo se aparte y el servidor arranque vacío para todos. Esto se dispara, por ejemplo, con un **rollback** a una versión del servidor anterior a la que introdujo `range.kind:"absolute"` (BRD-09) después de que alguien guardó un widget con rango personalizado (el servidor viejo no conoce ese `kind`), o al bajar `LIMITS` (p. ej. `maxWidgetsPerBoard`) por debajo de lo ya guardado. Mitigación: el contenido queda íntegro en `boards.corrupt-<ts>.json` (y el `.bak`), y se recupera a mano. El `README.md` MUST advertir que un rollback de versión del servidor puede producir esto y explicar cómo recuperar el archivo (cumplido en el commit `4f11b78`, README del Dashboard). Una validación por tablero (conservar los válidos, apartar solo los inválidos) NO forma parte de este cambio.

#### Scenario: archivo ausente
- GIVEN un directorio sin `boards.json`
- WHEN se abre el store
- THEN `list()` devuelve `[]` y NO existe `boards.json`

#### Scenario: JSON roto
- GIVEN `boards.json` con contenido `{ "schemaVersion": 1, "boards": [ ` (truncado)
- WHEN se abre el store
- THEN `list()` es `[]`, existe `boards.corrupt-<ts>.json` con el contenido original y el log tiene exactamente una línea que NO contiene `"schemaVersion"`

#### Scenario: JSON válido pero esquema inválido
- GIVEN `boards.json` = `{"schemaVersion":1,"boards":[{"id":"x"}]}`
- WHEN se abre
- THEN se aparta como corrupto y arranca vacío

#### Scenario: versión de esquema futura
- GIVEN `{"schemaVersion":2,"boards":[]}`
- WHEN se abre
- THEN se trata como inválido (aparta y vacío)

---

### Requirement: BRD-05 Mutex en proceso

Todas las mutaciones (`create`, `update`, `remove`) MUST serializarse con una cola de promesas por store; un fallo en una mutación MUST NOT romper la cola. Las lecturas (`list`, `get`) leen el estado confirmado en memoria sin esperar escrituras en curso.

#### Scenario: dos updates concurrentes con la misma baseVersion
- GIVEN un board en `version 1` y `Promise.all([update(id,A,1), update(id,B,1)])`
- WHEN ambas se ejecutan
- THEN exactamente una devuelve `ok` (versión 2) y la otra `conflict`; el archivo final tiene la versión 2 con el contenido del ganador

#### Scenario: la cola sobrevive a un fallo
- GIVEN un `rename` que falla solo la primera vez
- WHEN `create(A)` (falla) y luego `create(B)`
- THEN `create(B)` resuelve y `list()` contiene solo B

---

### Requirement: BRD-06 Rutas `/api/boards*`

Todas bajo `/api/*` (heredan el middleware Bearer existente: sin token válido → 401 `{error:"unauthorized"}`). `AppDeps.boards?: BoardStore`; si falta, TODAS las rutas responden 503 `{error:"boards_unavailable"}`. Formato de error `{ error: "<codigo_snake>", message?: string }`. Cuerpos > `LIMITS.maxBodyBytes` (262144 bytes) → 413 `{error:"payload_too_large"}`: si `content-length` ya declara más, se responde 413 sin leer el cuerpo; si no (ausente o mentiroso), el cuerpo se lee por trozos y la lectura se corta (cancelando el stream) al superar el límite, siempre ANTES de `JSON.parse` (CODE-REVIEW BAJO-07; commit `b2f44bf`).

| Ruta | Body | Éxito | Errores |
|---|---|---|---|
| `GET /api/boards` | — | 200 `{ "boards": BoardSummary[] }` | 401, 503 |
| `POST /api/boards` | `BoardInput` (los `id` de widget del cliente se descartan: los asigna el servidor) | 201 `{ "board": Board }` | 400 `invalid_body` (+`message` = primer issue: `"<path>: <mensaje>"`), 413, 409 `{error:"limit_reached",message:"Máximo 100 tableros"}` |
| `GET /api/boards/:id` | — | 200 `{ "board": Board }` | 404 `{error:"board_not_found"}` |
| `PUT /api/boards/:id` | `BoardInput & { baseVersion: number }` (entero ≥ 1; los `id` de widget del cliente SE aceptan y conservan) | 200 `{ "board": Board }` | 400, 404, 413, 409 `{ "error":"version_conflict", "board": Board }` |
| `DELETE /api/boards/:id` | — | 200 `{ "deleted": true }` | 404 `{error:"board_not_found"}` |

Cuerpo JSON inválido (no parsea) → 400 `invalid_body`. Error del store (disco) → 500 `{ "error":"storage_error", "message":"No se pudo guardar el tablero" }` (sin rutas de disco ni stack). Validación de herramienta: el catálogo se consulta **UNA sola vez por request** (`deps.tools.getCatalog()`, no una `find` por fuente: con el MCP caído, una consulta por fuente congelaba el guardado). Si alguna `sources[].tool` figura en ese catálogo con `readOnly === false` → 400 `{error:"invalid_body",message:"La tool <tool> no es de solo lectura"}`; si la tool no existe en el catálogo o el catálogo no está disponible (`getCatalog` lanza) → se ACEPTA (el widget queda "obsoleto" en el front). Esta regla es defensa en profundidad, no la barrera real: la protección verdadera es la compuerta de `ToolService.call` (una escritura nunca se ejecuta sin aprobación).

#### Scenario: sin token
- GIVEN `GET /api/boards` sin header `authorization`
- WHEN se invoca con `app.request`
- THEN 401 `{error:"unauthorized"}`

#### Scenario: crear
- GIVEN Bearer válido y el body de BRD-01 (ejemplo completo)
- WHEN `POST /api/boards`
- THEN 201, `board.version === 1`, `board.widgets[0].id` matchea `^w_[0-9a-f]{8}$`

#### Scenario: body inválido
- GIVEN `POST /api/boards` con `{ "name": "", "widgets": [] }`
- WHEN se invoca
- THEN 400 `{error:"invalid_body", message}` con `message` que empieza con `"name:"`

#### Scenario: JSON roto
- GIVEN `POST /api/boards` con body `{not json`
- WHEN se invoca
- THEN 400 `invalid_body`

#### Scenario: not found
- GIVEN `GET /api/boards/b_deadbeef` inexistente
- WHEN se invoca
- THEN 404 `{error:"board_not_found"}`

#### Scenario: PUT con versión vieja → 409
- GIVEN un board en `version 3` y `PUT` con `baseVersion: 2`
- WHEN se invoca
- THEN 409 `{error:"version_conflict", board}` con `board.version === 3`, y `GET` posterior devuelve el board sin cambios

#### Scenario: PUT ok
- GIVEN `baseVersion` igual a la versión actual
- WHEN `PUT`
- THEN 200 con `board.version` incrementada en 1

#### Scenario: tool no readOnly
- GIVEN un catálogo falso donde `handoff__handoffs_create` tiene `readOnly:false`
- WHEN `POST` con una fuente de esa tool
- THEN 400 `invalid_body` con `message === "La tool handoff__handoffs_create no es de solo lectura"`

#### Scenario: tool desconocida o catálogo caído
- GIVEN `deps.tools.getCatalog` lanza, o el catálogo no contiene `obs__nueva`
- WHEN `POST` con `tool:"obs__nueva"`
- THEN 201 (se acepta)

#### Scenario: el catálogo se consulta una sola vez por request
- GIVEN un `deps.tools` falso que cuenta las llamadas a `getCatalog` y un body con un widget de 3 fuentes
- WHEN `POST` y luego `PUT`
- THEN cada request llama `getCatalog` exactamente 1 vez

#### Scenario: payload grande
- GIVEN un body de 300 000 bytes
- WHEN `POST /api/boards`
- THEN 413 `{error:"payload_too_large"}`

#### Scenario: payload grande sin `content-length` fiable
- GIVEN un body de 300 000 bytes enviado sin `content-length` (o con uno menor al real)
- WHEN `POST /api/boards`
- THEN 413 `{error:"payload_too_large"}` y el stream del cuerpo se cancela al superar el límite

#### Scenario: delete
- GIVEN un board existente
- WHEN `DELETE /api/boards/:id` y luego `GET`
- THEN 200 `{deleted:true}` y luego 404

#### Scenario: store no inyectado
- GIVEN `createApp` sin `boards`
- WHEN `GET /api/boards` con token válido
- THEN 503 `{error:"boards_unavailable"}` (los tests existentes de `app.test.ts` no pasan `boards` y siguen verdes)

#### Scenario: fallo de disco
- GIVEN un store que rechaza con `Error("EIO /ruta/secreta")`
- WHEN `POST`
- THEN 500 `{error:"storage_error",message:"No se pudo guardar el tablero"}` y el body NO contiene `"/ruta/secreta"`

---

### Requirement: BRD-07 Configuración `dataDir`

`DashboardConfig` MUST sumar `dataDir: string`; `loadConfig(env)` (puro) MUST devolver `env.DASHBOARD_DATA_DIR?.trim() || "./data"` sin resolver rutas. `server/src/index.ts` MUST resolverlo con `path.resolve(process.cwd(), config.dataDir)`, abrir `openFileBoardStore({ dir })` ANTES de `createApp` y pasar `boards` en `AppDeps`. `.gitignore` MUST incluir la línea `data/`; `env.example` MUST documentar `DASHBOARD_DATA_DIR` (comentado, con default); `README.md` MUST explicar: archivo, backup `.bak`, archivo `boards.corrupt-*.json`, restauración manual y que en producción debe ser un volumen persistente.

#### Scenario: default
- GIVEN `loadConfig({MCP_HTTP_KEY:"k",HELMCODE_API_KEY:"h",DASHBOARD_TOKEN:"x".repeat(16)})`
- WHEN se evalúa
- THEN `dataDir === "./data"`

#### Scenario: override con espacios
- GIVEN `DASHBOARD_DATA_DIR: "  /var/lib/dash  "`
- WHEN `loadConfig`
- THEN `dataDir === "/var/lib/dash"`

#### Scenario: `.gitignore`
- GIVEN el `.gitignore` del repo
- WHEN se lee
- THEN contiene una línea exacta `data/`

---

### Requirement: BRD-08 Solo configuración, nunca datos de clientes

El formato persistido MUST contener únicamente configuración (tool, args, rutas, etiquetas). El servidor NO MUST guardar resultados de tools en `boards.json`. `args` MUST ser JSON plano (`z.record(z.unknown())`); si `JSON.stringify(args)` supera 4096 caracteres → 400.

#### Scenario: args enormes
- GIVEN `args = { q: "x".repeat(5000) }`
- WHEN `POST`
- THEN 400 `invalid_body` con mensaje `"…args…"` indicando tamaño máximo

---

### Requirement: BRD-09 Rango personalizado (`range.kind: "absolute"`)

Además del rango relativo, `WidgetConfig.range` MUST admitir `{ kind:"absolute", from, to }` con `from` y `to` strings `AAAA-MM-DD` que sean **fechas de calendario reales** (se rechaza `2026-02-31`, mes 13, formatos sueltos como `2026-1-5`; la verificación es por vuelta con `Date.UTC`). Reglas, implementadas en `server/src/dateRange.ts` (módulo puro, sin `node:*`, reutilizado por la SPA) y aplicadas en `boardSchema.ts` (`rangeSchema`, unión discriminada por `kind`):
- `from <= to`; si no, error `"La fecha «Desde» no puede ser posterior a «Hasta»."`.
- Ancho máximo **90 días inclusive** (`dayNumber(to) - dayNumber(from) + 1 <= 90`; `MAX_ABSOLUTE_DAYS = 90`); si no, `"El rango no puede superar 90 días."`.
- Fecha inválida: `"La fecha «Desde» no es válida. Usá el formato AAAA-MM-DD."` / `"La fecha «Hasta» no es válida. …"`.
- Los errores de ancho/orden se reportan sobre `range.to`; los de formato, sobre el propio campo (`range.from` / `range.to`). Mensajes en español, sin prefijos internos.

Zona horaria (la usa la SPA al ejecutar, ver WBU-13): las fechas son días calendario en **hora de la Ciudad de México, UTC-6 fijo** (sin horario de verano). El servidor solo persiste las dos fechas; NO persiste instantes. Las tools reciben `from`/`to` ISO que calcula el front: `from` = 00:00 CDMX del día `from` (= 06:00Z) y `to` **exclusivo** = 00:00 CDMX del día siguiente a `to`.

#### Scenario: rango válido
- GIVEN `range = {kind:"absolute", from:"2026-10-01", to:"2026-10-07"}`
- WHEN se valida un widget con ese rango
- THEN `success === true`

#### Scenario: un solo día
- GIVEN `from === to === "2026-10-01"`
- WHEN se valida
- THEN es válido (ancho 1)

#### Scenario: fecha inexistente
- GIVEN `from:"2026-02-31"`
- WHEN se valida
- THEN falla con `"La fecha «Desde» no es válida. Usá el formato AAAA-MM-DD."` en `widgets.0.range.from`

#### Scenario: `from` posterior a `to`
- GIVEN `from:"2026-10-08"`, `to:"2026-10-01"`
- WHEN se valida
- THEN falla en `widgets.0.range.to` con `"La fecha «Desde» no puede ser posterior a «Hasta»."`

#### Scenario: máximo 90 días inclusive
- GIVEN `from:"2026-01-01"` y `to:"2026-03-31"` (90 días) y otro caso con `to:"2026-04-01"` (91 días)
- WHEN se valida cada uno
- THEN el primero es válido y el segundo falla con `"El rango no puede superar 90 días."`

#### Scenario: `kind` desconocido
- GIVEN `range:{kind:"rolling",days:7}`
- WHEN se valida
- THEN falla (la unión solo admite `relative` y `absolute`)

---

## Matriz de trazabilidad (requisito → lote)

| Requisito | L0 | L1 | L2 | L3 | L4 | L5 | L6 |
|---|---|---|---|---|---|---|---|
| BRD-01 validación y límites | | | | usa tipos | X | | |
| BRD-02 interfaz y memoria | | | | | X | | |
| BRD-03 archivo atómico | | | | | X | | |
| BRD-04 arranque corrupto | | | | | X | | |
| BRD-05 mutex | | | | | X | | |
| BRD-06 rutas | | | | | X | consume | |
| BRD-07 `dataDir` | | | | | X | | |
| BRD-08 solo config | | | | | X | | |
| BRD-09 rango personalizado | | | | usa tipos | agregado post-L5 (commit `e68034e`) | consume (WBU-13) | |
