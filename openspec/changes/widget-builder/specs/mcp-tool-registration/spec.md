# Delta para mcp-tool-registration (repo MCP)

Nota de base: NO existe `openspec/specs/mcp-tool-registration/spec.md` (la propuesta lo anticipa). El comportamiento "actual" se tomó leyendo `MCP/src/registerTools.ts` y `MCP/src/registerTools.test.ts`. Los bloques MODIFIED incluyen el requisito completo; el archive crea la spec principal a partir de ellos.

Repo: `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`. Rama `feat/output-contracts`. Lote: L1.

## MODIFIED Requirements

### Requirement: MTR-01 Registro de una tool por op del catálogo vía `registerTool`

`registerTools(server: McpServer, call: CallN8n = callN8n): void` (el 2.º parámetro es opcional y retrocompatible: permite inyectar un `callN8n` falso en los escenarios; R-15) MUST registrar **una tool por cada op de `opsCatalog`** (≥ 95; hoy 95) usando **`server.registerTool(name, config, cb)`** y NO `server.tool(...)`. El nombre es `toolNameFor(domain.name, opDef.op)`. El `config` MUST ser:

```ts
{
  title: titleFor(toolName),                     // nombre legible en español (src/toolTitles.ts); lo lee el Dashboard como ToolInfo.title
  description,                                   // igual que hoy (con la nota "Operación asíncrona" si opDef.async)
  inputSchema: opDef.params,                     // SOLO si Object.keys(opDef.params).length > 0; si no, la clave se OMITE
  outputSchema: outputSchemaFor(toolName),       // contrato u opaco; se OMITE solo con el interruptor MCP_OUTPUT_SCHEMAS=off
  annotations: { readOnlyHint: isReadOnlyTool(toolName) },
}
```

El callback MUST conservar la rama: con params → `(args) => handle(args)`; sin params → `() => handle({})` (con `registerTool` y sin `inputSchema` el callback recibe `(extra)`, que se ignora).

**Interruptor de rollback `MCP_OUTPUT_SCHEMAS=off`.** Si `process.env.MCP_OUTPUT_SCHEMAS`, sin espacios y sin distinguir mayúsculas, vale `off`, `registerTools` MUST registrar todas las tools como antes de los contratos: SIN `outputSchema` y devolviendo solo `content` + `isError` (SIN `structuredContent`). Cualquier otro valor, o la variable ausente, deja los contratos activos (comportamiento por defecto, "SIEMPRE" en el sentido de que no hay otra forma de omitirlo). Se evalúa **al registrar** (no al importar): el modo HTTP crea un `McpServer` por request, así que cambiar la variable y reiniciar basta, sin redeploy de código. En ambos modos los nombres y los `readOnlyHint` son idénticos.
(Previously: `server.tool(name, description, params, annotations, handle)` / `server.tool(name, description, annotations, () => handle({}))`, sin `outputSchema`, sin `title` y sin interruptor.)

> Nota de ubicación (verificada con git el 2026-10-30): el interruptor `MCP_OUTPUT_SCHEMAS`, `outputSchemasEnabled()` y `toLegacyCallToolResult` ya están en `main` del MCP (merge `e8b07ad`). El campo `title` (`titleFor`, `src/toolTitles.ts`) todavía NO está en `main`: vive en las ramas `feat/dashboard-contracts` (commit `c0c99f0`, worktree `MCP-wt-dashboard`) y `feat/tool-titles`, pendientes de merge. Hasta entonces el Dashboard usa su diccionario `TOOL_TITLES` como respaldo (ver WBU-14).

#### Scenario: tool con params
- GIVEN un servidor falso que implementa `registerTool(name, config, cb)` y registra en un array
- WHEN se llama `registerTools(fake)`
- THEN para `crm__contacts_by_phone` el `config.inputSchema` es `opDef.params` (objeto no vacío), `config.outputSchema` está definido y `config.annotations.readOnlyHint === true`

#### Scenario: tool sin params omite inputSchema
- GIVEN la op `crm.owners.list` (tool `crm__owners_list`, con `params: {}` real; también sirven `faq__faq_coverage`, `plates__plates_catalog`, `vehicles__vehicles_purposes`). NO usar `conversations.sessions.active`: SÍ tiene params (`hours`) (R-19)
- WHEN se registra
- THEN `Object.hasOwn(config, "inputSchema") === false` y el callback invocado con `({})` no rompe

#### Scenario: `title` legible
- GIVEN el fake con `registerTool`
- WHEN se registra todo
- THEN cada `config.title` es un string no vacío (`titleFor(toolName)`)

#### Scenario: interruptor `MCP_OUTPUT_SCHEMAS=off`
- GIVEN `process.env.MCP_OUTPUT_SCHEMAS = " OFF "` (se restaura el valor original al terminar el test)
- WHEN se llama `registerTools(fake)` y se invoca un callback con éxito, con error y con respuesta asíncrona
- THEN ninguna tool tiene `outputSchema` en su `config`, ningún resultado trae `structuredContent` y los nombres y `readOnlyHint` coinciden con el modo normal; con la variable ausente o con otro valor (p. ej. `on`) los contratos siguen activos

#### Scenario: cantidad y escrituras
- GIVEN `registerTools(fake)`
- WHEN termina
- THEN se registraron exactamente tantas tools como ops de `opsCatalog` (≥ 95); toda tool fuera de `READ_ONLY_TOOLS` tiene `annotations.readOnlyHint === false`

#### Scenario: nunca se usa la API vieja
- GIVEN un fake cuyo método `tool` lanza `Error("deprecated")`
- WHEN se llama `registerTools(fake)`
- THEN no lanza (no se invoca `server.tool`)

---

### Requirement: MTR-02 Respuesta con `content` + `structuredContent` + `isError`

El handler MUST llamar `callN8n(domain.name, opDef.op, args)` y devolver:

```ts
{
  content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],  // idéntico a hoy
  structuredContent: JSON.parse(text) as Record<string, unknown>,                // equivalente profundo al texto serializado, sin claves `undefined` (R-14)
  isError: !result.ok,
}
```

`structuredContent` MUST obtenerse con `JSON.parse(text)` del mismo texto que va en `content[0].text` (no es el mismo objeto en memoria: así queda JSON-limpio, sin claves `undefined`, y es deep-equal al texto). Las respuestas con `ok:false` MUST tener `isError:true` y el SDK no las valida contra `outputSchema`. Con `MCP_OUTPUT_SCHEMAS=off` (ver MTR-01) el resultado MUST ser solo `{ content, isError }`, SIN `structuredContent`.
(Previously: solo `content` e `isError`; sin `structuredContent`.)

#### Scenario: éxito
- GIVEN `callN8n` devuelve `{ok:true,data:{items:[],total:0,ventana_horas:24},trace_id:"t",took_ms:5}`
- WHEN se invoca el callback registrado
- THEN `structuredContent` deep-equal a ese objeto, `isError === false` y `JSON.parse(content[0].text)` deep-equal a `structuredContent`

#### Scenario: error de n8n
- GIVEN `callN8n` devuelve `{ok:false,error:"timeout",trace_id:"t"}`
- WHEN se invoca
- THEN `isError === true`, `structuredContent.ok === false` y `content[0].text` contiene `"timeout"`

#### Scenario: respuesta asíncrona 202
- GIVEN `callN8n` devuelve `{ok:true,job_id:"j1",data:{}}` para una op `async`
- WHEN se invoca
- THEN `structuredContent.job_id === "j1"` e `isError === false`

#### Scenario: STUB no pasa a isError por validación del SDK
- GIVEN un `McpServer` real + `InMemoryTransport` y `callN8n` falso que devuelve `ok:true` con `data:{mensaje:"TODO",params_recibidos:{},motivo_bloqueo:"x"}` en una tool contratada
- WHEN el cliente llama la tool
- THEN `res.isError` es falsy (el SDK validó y aceptó el STUB)

#### Scenario: `{error}` embebido
- GIVEN `callN8n` devuelve `ok:true`, `data:{items:[],total:0,error:"n8n 500"}`
- WHEN el cliente llama la tool contratada
- THEN `res.isError` es falsy y `res.structuredContent.data.error === "n8n 500"`

---

### Requirement: MTR-03 `registerTools.test.ts` reescrito sobre `registerTool`

`src/registerTools.test.ts` MUST reescribirse: el servidor falso expone `registerTool(name, config, cb)` (las annotations se leen de `config.annotations`, ya no posicionalmente con `annotationsOf`). Los tests que ya existen (toda op registrada, `readOnlyHint` coherente con la allowlist) MUST conservarse adaptados. El test NO debe hacer red: stubbea `globalThis.fetch` con `mock.method` de `node:test` o inyecta el cliente según permita `n8nClient.ts` sin refactor mayor.

#### Scenario: readOnlyHint
- GIVEN el fake con `registerTool`
- WHEN se registra todo
- THEN para cada nombre en `READ_ONLY_TOOLS`, `config.annotations.readOnlyHint === true`; para `KNOWN_WRITE_TOOLS`, `false`

#### Scenario: archivo de test en `npm test`
- GIVEN `package.json`
- WHEN se lee `scripts.test`
- THEN contiene `src/registerTools.test.ts` y `src/outputContracts.test.ts`

---

### Requirement: MTR-04 Compatibilidad hacia atrás

`content[0].text` MUST seguir siendo el envelope JSON pretty-printed (2 espacios) idéntico al anterior, de modo que el Dashboard viejo y el chat IA funcionen sin cambios. El transporte stdio (`src/index.ts`) y HTTP (`src/httpServer.ts`, un `McpServer` por request) MUST seguir llamando `registerTools(server)` sin cambios de firma.

#### Scenario: Dashboard sin actualizar
- GIVEN el MCP nuevo y un cliente que solo lee `content[0].text`
- WHEN llama `obs__metrics_funnel`
- THEN `JSON.parse(text)` produce `{ok,data,trace_id,took_ms}` igual que antes

#### Scenario: un McpServer por request
- GIVEN `httpServer.ts` creando un `McpServer` nuevo por request
- WHEN llegan dos requests seguidas
- THEN ambas ven el mismo `tools/list` (el registro es determinista)

---

## Matriz de trazabilidad (requisito → lote)

| Requisito | L0 | L1 | L2 | L3 | L4 | L5 | L6 |
|---|---|---|---|---|---|---|---|
| MTR-01 registerTool | | X | | | | | |
| MTR-02 structuredContent | | X | | | | | |
| MTR-03 tests reescritos | | X | | | | | |
| MTR-04 compatibilidad | | X | | | | | |
