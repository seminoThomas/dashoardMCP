# Delta para mcp-tool-registration (repo MCP)

Nota de base: NO existe `openspec/specs/mcp-tool-registration/spec.md` (la propuesta lo anticipa). El comportamiento "actual" se tomó leyendo `MCP/src/registerTools.ts` y `MCP/src/registerTools.test.ts`. Los bloques MODIFIED incluyen el requisito completo; el archive crea la spec principal a partir de ellos.

Repo: `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`. Rama `feat/output-contracts`. Lote: L1.

## MODIFIED Requirements

### Requirement: MTR-01 Registro de una tool por op del catálogo vía `registerTool`

`registerTools(server: McpServer): void` (misma firma exportada de `src/registerTools.ts`) MUST registrar **una tool por cada op de `opsCatalog`** (95 en total) usando **`server.registerTool(name, config, cb)`** y NO `server.tool(...)`. El nombre es `toolNameFor(domain.name, opDef.op)`. El `config` MUST ser:

```ts
{
  description,                                   // igual que hoy (con la nota "Operación asíncrona" si opDef.async)
  inputSchema: opDef.params,                     // SOLO si Object.keys(opDef.params).length > 0; si no, la clave se OMITE
  outputSchema: outputSchemaFor(toolName),       // SIEMPRE (contrato u opaco)
  annotations: { readOnlyHint: isReadOnlyTool(toolName) },
}
```

El callback MUST conservar la rama: con params → `(args) => handle(args)`; sin params → `() => handle({})` (con `registerTool` y sin `inputSchema` el callback recibe `(extra)`, que se ignora).
(Previously: `server.tool(name, description, params, annotations, handle)` / `server.tool(name, description, annotations, () => handle({}))`, sin `outputSchema`.)

#### Scenario: tool con params
- GIVEN un servidor falso que implementa `registerTool(name, config, cb)` y registra en un array
- WHEN se llama `registerTools(fake)`
- THEN para `crm__contacts_by_phone` el `config.inputSchema` es `opDef.params` (objeto no vacío), `config.outputSchema` está definido y `config.annotations.readOnlyHint === true`

#### Scenario: tool sin params omite inputSchema
- GIVEN la op `conversations.sessions.active` (sin params)
- WHEN se registra
- THEN `Object.hasOwn(config, "inputSchema") === false` y el callback invocado con `({})` no rompe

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
  structuredContent: result as Record<string, unknown>,                          // MISMO objeto que se serializó al texto
  isError: !result.ok,
}
```

`structuredContent` y el JSON de `content[0].text` MUST ser equivalentes (`JSON.parse(text)` deep-equal a `structuredContent`). Las respuestas con `ok:false` MUST tener `isError:true` y el SDK no las valida contra `outputSchema`.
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
