# Delta para tool-catalog (repo Dashboard, server)

Nota de base: NO existe `openspec/specs/tool-catalog/spec.md`. El comportamiento "actual" sale de `server/src/tools.ts`, `server/src/toolService.ts` y `server/src/tools.test.ts`. Los bloques MODIFIED son completos; el archive crea la spec principal.

Repo: `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`. Lotes: L2 (TCT-01..04), L3 (TCT-06, lib pura del front; R-48) y L4 (TCT-05).

## MODIFIED Requirements

### Requirement: TCT-01 `ToolInfo` expone `outputSchema`

`server/src/tools.ts` MUST agregar `outputSchema?: Record<string, unknown>` a `ToolInfo` (el tipo exportado) y `outputSchema?: unknown` a `McpTool` (tipo interno, no exportado: el escenario pasa `"texto"`, `[1]` y `null`, que no tipan contra `Record`; R-28). `ToolInfo` MUST sumar además `title?: string` (nombre amigable declarado por el MCP: `tool.title ?? tool.annotations?.title`, con `trim()`; la clave se OMITE si no hay título o queda vacío). `toToolInfo(tool)` MUST copiar `outputSchema` a `ToolInfo` **solo si** es un objeto plano (`typeof === "object"`, no `null`, no array); en cualquier otro caso la clave MUST estar AUSENTE (no `undefined` explícito) para que `assert.deepEqual` de los tests existentes siga pasando. El resto de los campos (`name`, `domain`, `description`, `inputSchema` con default `{type:"object",properties:{}}`, `readOnly`, `async`) no cambia.
(Previously: `toToolInfo` descartaba `outputSchema`; `ToolInfo` no tenía el campo ni `title`.)

#### Scenario: MCP nuevo con outputSchema
- GIVEN `toToolInfo({ name:"obs__metrics_funnel", description:"d", inputSchema:{type:"object",properties:{}}, annotations:{readOnlyHint:true}, outputSchema:{type:"object",properties:{data:{"x-rows":{"id":"funnel","label":"Embudo"}}}} })`
- WHEN se evalúa
- THEN `info.outputSchema` deep-equal al schema original y `info.readOnly === true`

#### Scenario: MCP viejo sin outputSchema
- GIVEN `toToolInfo({ name:"crm__owners_list", description:"d" })`
- WHEN se evalúa
- THEN `Object.hasOwn(info, "outputSchema") === false` y `info.inputSchema` es el default

#### Scenario: outputSchema inválido se ignora
- GIVEN `outputSchema: "texto"` y otro caso `outputSchema: [1]` y otro `null`
- WHEN se evalúa cada uno
- THEN la clave `outputSchema` está ausente en los tres

#### Scenario: `title` del MCP
- GIVEN `toToolInfo({ name:"crm__owners_list", title:"  Responsables  ", description:"d" })`, otro con solo `annotations:{title:"X"}` y otro sin título
- WHEN se evalúa cada uno
- THEN `info.title` es `"Responsables"`, `"X"` y la clave `title` está ausente (`Object.hasOwn(info,"title") === false`) respectivamente

#### Scenario: tipos llegan al front
- GIVEN `web/src/lib/types.ts` que reexporta `ToolInfo` desde `../../../server/src/tools` (solo tipos)
- WHEN el front usa `info.outputSchema`
- THEN `npm run typecheck` pasa sin cambios en `types.ts`

---

### Requirement: TCT-02 `parseToolResult` prefiere `structuredContent`

`McpCallResult` MUST sumar `structuredContent?: unknown`. `parseToolResult(res)` MUST: (1) si `res.structuredContent` es un objeto plano (no `null`, no array) con `typeof ok === "boolean"`, usarlo como `ToolResult` (aplicando `isError → { ...body, ok:false }`); (2) en cualquier otro caso, comportarse EXACTAMENTE como hoy (parsear `content.find(type==="text").text`; sin texto → `{ok:false,error:"Respuesta vacía del MCP"}`; texto no-JSON → `{ok:false,error:text}`).
(Previously: solo se parseaba el texto de `content`.)

#### Scenario: structuredContent válido
- GIVEN `res = { structuredContent:{ok:true,data:{n:1},trace_id:"t"}, content:[{type:"text",text:"NO-JSON"}] }`
- WHEN `parseToolResult(res)`
- THEN devuelve `{ok:true,data:{n:1},trace_id:"t"}` (ignora el texto)

#### Scenario: isError fuerza ok:false
- GIVEN `res = { isError:true, structuredContent:{ok:true,data:{}}, content:[] }`
- WHEN `parseToolResult(res)`
- THEN `ok === false`

#### Scenario: structuredContent sin `ok` cae al texto
- GIVEN `res = { structuredContent:{foo:1}, content:[{type:"text",text:"{\"ok\":true,\"data\":{}}"}] }`
- WHEN `parseToolResult(res)`
- THEN devuelve `{ok:true,data:{}}` desde el texto

#### Scenario: structuredContent array se ignora
- GIVEN `res = { structuredContent:[1,2], content:[{type:"text",text:"{\"ok\":true}"}] }`
- WHEN se parsea
- THEN usa el texto → `{ok:true}`

#### Scenario: sin nada
- GIVEN `res = {}`
- WHEN se parsea
- THEN `{ok:false,error:"Respuesta vacía del MCP"}`

#### Scenario: los 5 tests existentes de `parseToolResult` siguen verdes
- GIVEN `server/src/tools.test.ts` (tests previos sin `structuredContent`)
- WHEN corre `npm test`
- THEN pasan sin modificaciones

---

### Requirement: TCT-03 El catálogo sigue funcionando con un MCP sin contratos

`GET /api/tools` MUST devolver las tools aunque ninguna tenga `outputSchema` (MCP viejo): las entradas simplemente no traen la clave. `mcpGateway.listTools()` MUST seguir tolerando `outputSchema` con claves `x-*` (el Ajv del SDK trabaja con `strict:false`) y NO se agrega validación propia del lado del Dashboard. `createMcpGateway` NO cambia su estrategia de un `Client` por operación.

#### Scenario: MCP viejo
- GIVEN un `McpGateway` falso que lista tools sin `outputSchema`
- WHEN `GET /api/tools` con Bearer válido
- THEN responde 200 y ninguna tool del JSON tiene la clave `outputSchema`

#### Scenario: MCP nuevo con `x-*`
- GIVEN el gateway devuelve tools con `outputSchema` que incluye `"x-rows"`
- WHEN `GET /api/tools`
- THEN el JSON conserva las claves `x-*` sin modificarlas

#### Scenario: integración real
- GIVEN `server/src/mcpGateway.integration.test.ts` contra el MCP real + mock alineado
- WHEN llama `callTool("conversations__sessions_active", {})`
- THEN `result.ok === true` y el catálogo listado incluye `outputSchema` para esa tool

---

### Requirement: TCT-04 Piso del SDK en el Dashboard

`package.json` del Dashboard MUST declarar `"@modelcontextprotocol/sdk": "^1.31.0"`.

#### Scenario: piso
- GIVEN `package.json`
- WHEN se lee la dependencia
- THEN es `"^1.31.0"`

---

## ADDED Requirements

### Requirement: TCT-05 Caché y dedupe de lecturas idénticas en `ToolService`

`ToolService` (`server/src/toolService.ts`) MUST cachear y deduplicar **solo** llamadas que (a) pasan por la rama `status:"ok"` de `call()` (tool conocida, `readOnly`, catálogo no `stale`) y (b) resultan en `result.ok === true`. Parámetros nuevos en `Deps`: `readCacheTtlMs?: number` (default `30_000`; `0` desactiva la caché pero NO el dedupe de vuelo), `readCacheMax?: number` (default `200`). Clave: `` `${name}:${hashArgs(args)}` `` donde `hashArgs` (de `server/src/approvals.ts`) canonicaliza los args ordenando las claves de objetos recursivamente, así que el orden de claves no cambia la clave (R-21). Reglas:
- Llamadas concurrentes con la misma clave comparten UNA promesa a `gateway.callTool`.
- Resultados con `ok:false` NO se cachean (y la entrada de vuelo se limpia).
- TTL medido con `this.now()` (reloj inyectable `deps.now`) desde que la llamada **resuelve** (no desde que arranca).
- Al superar `readCacheMax`, se evicta la entrada más antigua.
- Escrituras (`!readOnly`), catálogo `stale` y `claimAndRun` NUNCA LEEN la caché.
- **Invalidación tras escritura aprobada:** `claimAndRun` MUST vaciar TODA la caché de lecturas y los dedupes en vuelo cuando una escritura aprobada se ejecuta (en un `finally`: con `ok:true`, con `ok:false` o aunque la llamada lance), para que las lecturas posteriores arranquen de cero y no compartan promesas anteriores a la escritura. Los rechazos (`not_found`, `expired`, `hash_mismatch`, `wrong_scope`, `unknown_tool`) retornan antes de ejecutar y NO invalidan nada.

#### Scenario: segunda llamada idéntica dentro del TTL
- GIVEN un gateway falso que cuenta llamadas y un `ToolService` con `now` controlado
- WHEN `call("obs__metrics_funnel",{from:"A",to:"B"})` dos veces con 5 s de diferencia
- THEN `gateway.callTool` se invoca 1 vez y ambas devuelven el mismo `result`

#### Scenario: expira el TTL
- GIVEN la misma configuración
- WHEN la segunda llamada ocurre 31 s después
- THEN `gateway.callTool` se invoca 2 veces

#### Scenario: dedupe de vuelo
- GIVEN dos `call()` simultáneas (`Promise.all`) con args `{b:1,a:2}` y `{a:2,b:1}`
- WHEN el gateway tarda en responder
- THEN `gateway.callTool` se invoca 1 vez (la clave ignora el orden de claves)

#### Scenario: error no se cachea
- GIVEN el gateway devuelve `{ok:false,error:"x"}` y luego `{ok:true,data:{}}`
- WHEN se llama dos veces seguidas con los mismos args
- THEN ambas llegan al gateway (2 invocaciones)

#### Scenario: escritura no usa caché
- GIVEN una tool `readOnly:false`
- WHEN se llama dos veces
- THEN ambas devuelven `status:"approval_required"` y el gateway no se invoca

#### Scenario: args distintos
- GIVEN dos llamadas con `from` distinto
- WHEN se ejecutan
- THEN son 2 invocaciones al gateway

#### Scenario: una escritura aprobada invalida la caché
- GIVEN una lectura ya cacheada y una escritura pendiente de aprobación
- WHEN `claimAndRun` ejecuta la escritura (incluso si resulta `ok:false` o lanza) y luego se repite la lectura
- THEN la lectura llega de nuevo al gateway (no se sirve la entrada cacheada ni la promesa en vuelo previa)

#### Scenario: un rechazo no invalida
- GIVEN una lectura cacheada y un `claimAndRun` con `hash_mismatch`
- WHEN se repite la lectura
- THEN se sirve desde la caché (el gateway no se invoca otra vez)

---

### Requirement: TCT-06 Rangos redondeados al cliente para que la caché pegue

`web/src/lib/widgets.ts` MUST exportar `roundedRange(days: number, now: Date = new Date()): DateRange` (sin tocar `lastDays`, que usan los 14 widgets actuales): `to` = próxima frontera de hora UTC estrictamente mayor o igual a `now` (si `now` ya está justo en la hora, `to = now`), `from = to − days·86_400_000`; ambos con `toISOString()`.

#### Scenario: dos instantes de la misma hora producen el mismo rango
- GIVEN `now1 = 2026-10-02T15:04:05.123Z` y `now2 = 2026-10-02T15:59:59.000Z`
- WHEN `roundedRange(7, now1)` y `roundedRange(7, now2)`
- THEN ambos devuelven `{ from:"2026-09-25T16:00:00.000Z", to:"2026-10-02T16:00:00.000Z" }`

#### Scenario: en punto exacto
- GIVEN `now = 2026-10-02T16:00:00.000Z`
- WHEN `roundedRange(1, now)`
- THEN `{ from:"2026-10-01T16:00:00.000Z", to:"2026-10-02T16:00:00.000Z" }`

#### Scenario: `lastDays` intacto
- GIVEN el test existente de `lastDays`
- WHEN corre
- THEN sigue pasando sin cambios

---

## Matriz de trazabilidad (requisito → lote)

| Requisito | L0 | L1 | L2 | L3 | L4 | L5 | L6 |
|---|---|---|---|---|---|---|---|
| TCT-01 `ToolInfo.outputSchema` | | | X | | | | |
| TCT-02 `parseToolResult` | | | X | | | | |
| TCT-03 MCP sin contratos | | | X | | | | |
| TCT-04 piso SDK | | | X | | | | |
| TCT-05 caché/dedupe | | | | | X | | |
| TCT-06 `roundedRange` | | | | X (lib pura) | | usa | |
