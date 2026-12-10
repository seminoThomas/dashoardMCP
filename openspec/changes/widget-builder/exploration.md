# Exploración: widget-builder (constructor de widgets en la pestaña "Datos")

Fecha: 2026-10-02 · Modo de artefactos: openspec · Proyecto engram: `dashboard-mcp`
Repos: Dashboard `C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP` (en adelante `DASH`) · MCP `C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP` (en adelante `MCP`).
Todo lo de abajo sale de leer código real. Lo único que NO se pudo hacer fue ejecutar un experimento con el SDK (el permiso de Bash para correr un script dentro del repo MCP fue denegado), así que el comportamiento del SDK está confirmado leyendo su fuente en `node_modules`, no ejecutándolo. Donde algo queda sin probar, está marcado como **[sin ejecutar]**.

---

## 0. Resumen ejecutivo (lo que tiene que saber quien implemente)

1. **`server.tool(...)` NO sirve para `outputSchema`.** El MCP registra con la API deprecada `server.tool()` (`MCP/src/registerTools.ts:31,33`), que no tiene parámetro de `outputSchema`. Hay que migrar a `server.registerTool(name, {description, inputSchema, outputSchema, annotations}, cb)`.
2. **`McpServer` solo acepta schemas de zod** (v3 o v4) para `outputSchema`; no acepta JSON Schema crudo. Para meter las anotaciones propias (`x-role`, `x-unit`, `x-rows`) en el JSON Schema que sale por `tools/list` hay un camino verificado: **zod v4 (`import { z } from "zod/v4"`) + `.meta({ "x-role": "time" })`**. El conversor del SDK usa `z4mini.toJSONSchema` y éste hace `Object.assign(result.schema, meta)` con la metadata registrada (`zod/v4/core/to-json-schema.js:504-507`). Con zod v3 (el `import { z } from "zod"` que usa hoy `opsCatalog.ts`) NO hay forma de emitir keywords custom. La versión instalada de zod es 3.25.76 en ambos repos, que ya trae el subpath `zod/v4` (exports en `MCP/node_modules/zod/package.json:34-35`). No hay que subir ninguna dependencia.
3. **El SDK valida `structuredContent` en el servidor** si la tool declara `outputSchema`: si falta y no es `isError` → error `Output validation error ... no structured content was provided`; si no cumple el schema → `Output validation error: Invalid structured content`. Ambos se convierten en un resultado `isError:true` con el mensaje como texto (`mcp.js:135-142,185-207`). **Consecuencia crítica**: las tools "stub" de n8n (`{mensaje:"TODO...", motivo_bloqueo}`), los `{error: "..."}` dentro de `data` y los `{found:false}` devuelven `ok:true` con un `data` que NO tiene la forma real; si el schema los rechaza, el dashboard dejaría de ver "Próximamente"/"error de n8n" y vería un error genérico del MCP. Ver §2.4.
4. **El cliente del dashboard NO valida hoy.** `createMcpGateway` abre un `Client` nuevo por cada operación (`DASH/server/src/mcpGateway.ts:15-26`) y `callTool` se invoca sin haber llamado `listTools` en ese cliente, así que `_cachedToolOutputValidators` está vacío y `Client.callTool` no valida ni exige `structuredContent` (`client/index.js:486-508`). Solo `listTools()` (en otro cliente efímero) compila los schemas con Ajv `strict:false`, por lo que `x-*` desconocidos no rompen (`validation/ajv-provider.js:7-12`).
5. **Los timestamps llegan convertidos a hora de CDMX como string ISO con offset**, no como epoch. `MCP/src/timezone.ts` convierte ISO-UTC con `Z` y números epoch-ms en claves que terminen en `en|at|timestamp|fecha|date` (regex `EPOCH_KEY_RE`). Los `outputSchema` deben declarar esos campos como `string`, no `number`. Los `periodo`/`por_dia` ya vienen como `"YYYY-MM-DD"` (no se tocan) salvo `intents.distribution` con `group_by`, cuyo `periodo` es un `Date` de Mongo (`$dateTrunc` en UTC) → termina como ISO CDMX **corrido al día anterior a las 18:00** (gotcha de re-bucketing, ver §6).
6. **Recharts no está instalado** en `DASH` (no existe `node_modules/recharts`). `npm view` confirma `recharts@2.15.4` (peer React 16–19) y `recharts@3.10.1` (peer React + **react-is** + react-dom). Hay que agregarlo a `package.json` y a `optimizeDeps.include` de `web/vite.config.ts` (bug previo "Outdated Optimize Dep").
7. **Las formas reales de `data` NO coinciden con `mock/fixtures.ts`** del MCP en varias tools (ej. mock `sessions.active` → `{total, sesiones}`; n8n real → `{items,total,ventana_horas}`). El test de integración del dashboard (`mcpGateway.integration.test.ts`) corre contra ese mock; si el `outputSchema` fuera estricto, rompería. Ver §1.5 y §2.5.
8. **El MCP se despliega solo al hacer push a `main`** (`MCP/.github/workflows/deploy-production.yml`, build Docker con `npm run build`). Cualquier cambio de MCP en `main` va a producción; conviene trabajarlo en rama y mergear solo con tests verdes. `start:http` sirve `dist/` (hay que recompilar), `dev:http` corre con tsx.

---

## 1. MCP (repo `MCP`)

### 1.1 Cómo se registran las tools

Archivos:
- `MCP/src/opsCatalog.ts` — catálogo declarativo: `opsCatalog: DomainDefinition[]` (línea 26), cada op `{op, description, async?, params: z.ZodRawShape}` (tipos en líneas 14-24). **Zod v3** (`import { z } from "zod"`, línea 1).
- `MCP/src/schemas.ts` — helpers compartidos de params: `dateRange = {from?, to?}` (líneas 20-23), `pagination = {limit?, cursor?}` (25-28), `sessionId`, `phone`, `email`, `priority`.
- `MCP/src/toolName.ts` — `toolNameFor(domain, op)` = `${domain}__${op.replace(/\./g,"_")}` (línea 2).
- `MCP/src/readOnlyOps.ts` — **allowlist de lectura** `READ_ONLY_TOOLS` (líneas 9-105, 69 nombres) y `KNOWN_WRITE_TOOLS` (108-122, 13 nombres); `isReadOnlyTool(name)` (124). Lo que no está en la allowlist cuenta como escritura.
- `MCP/src/registerTools.ts` — el helper de registro. Código actual completo y relevante:

```ts
// MCP/src/registerTools.ts:12-37
export function registerTools(server: McpServer): void {
  for (const domain of opsCatalog) {
    for (const opDef of domain.ops) {
      const toolName = toolNameFor(domain.name, opDef.op);
      const description = opDef.async ? `${opDef.description}\n\n⚠️ Operación asíncrona: ...` : opDef.description;
      // readOnlyHint=true solo para lo que está en la allowlist (ver readOnlyOps.ts).
      const annotations = { readOnlyHint: isReadOnlyTool(toolName) };

      const handle = async (args: Record<string, unknown>) => {
        const result = await callN8n(domain.name, opDef.op, args);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          isError: !result.ok,
        };
      };

      if (Object.keys(opDef.params).length > 0) {
        server.tool(toolName, description, opDef.params, annotations, handle);
      } else {
        server.tool(toolName, description, annotations, () => handle({}));
      }
    }
  }
}
```

- `MCP/src/n8nClient.ts` — único punto de salida. `callN8n(domain, op, params, traceId?)` hace `POST ${n8nBaseUrl}/webhook/mcp/${domain}` con body `{op, params, trace_id}` y header `X-MCP-Key`; devuelve `N8nResponse = {ok, data?, error?, trace_id, took_ms?, job_id?}` (líneas 5-12). Para `202` devuelve `{ok:true, job_id, data: body}`; para `!res.ok` devuelve `{ok:false, error}`; en el caso feliz `data: convertTimestampsToCdmx(body.data ?? body)` (línea 57).
- `MCP/src/index.ts` (stdio) y `MCP/src/httpServer.ts` (Streamable HTTP, **stateless: crea un `McpServer` + transport nuevo por request**, líneas 51-53). Ambos llaman `registerTools(server)`. Auth HTTP: `X-MCP-Key`/Bearer vía `httpAuth.ts`.

Tools totales: 95 (README del dashboard dice 95, `mcpGateway.integration.test.ts:66` exige `>= 95`). De ellas 69 son de lectura (allowlist).

### 1.2 Cómo se arma hoy la respuesta de `tools/call`

Envelope JSON pretty-printed en `content[0].text` y `isError: !result.ok`. **No** hay `structuredContent`. El envelope que arma n8n (nodo `Armar envelope` de cada `WF-API-*`) es:
```js
{ ok: true, data: $json.data, trace_id: $json.trace_id, took_ms: Date.now() - $json.startedAt }
```
Errores HTTP/timeout los fabrica `n8nClient.ts` (`ok:false, error`). El dashboard lo parsea con `parseToolResult` (`DASH/server/src/tools.ts:44-53`), que hace `JSON.parse(content.find(text).text)` y, si `isError`, fuerza `ok:false`.

### 1.3 Cómo se testea el MCP

- `npm test` = `tsx --test src/opsCatalog.test.ts src/httpAuth.test.ts src/version.test.ts src/readOnlyOps.test.ts src/registerTools.test.ts` (`MCP/package.json:15`). **Lista EXPLÍCITA de archivos**: un test nuevo que no se agregue a esa línea no corre nunca, sin avisar. (El dashboard en cambio usa glob.)
- Convenciones: `node:test` + `node:assert/strict`, imports con extensión `.js` (NodeNext), títulos en español. Ejemplo de patrón "clasificación exhaustiva" a replicar para outputSchema: `readOnlyOps.test.ts:14-27` (toda op del catálogo está clasificada en exactamente una lista; las listas no referencian tools inexistentes).
- `registerTools.test.ts` usa un **servidor falso que solo implementa `.tool(...)`** (líneas 12-21) y busca las annotations posicionalmente (`annotationsOf`, líneas 23-28). **Al migrar a `registerTool` este test y su fake HAY QUE reescribirlos** (el fake debe exponer `registerTool(name, config, cb)`; las annotations pasan a `config.annotations`).
- Mock de n8n: `MCP/mock/server.ts` + `MCP/mock/fixtures.ts`. Habla el protocolo del webhook (`POST /webhook/mcp/{dominio}`, `X-MCP-Key`, body `{op,params,trace_id}`), latencia simulada 80-300 ms, ops async devuelven `202 {job_id}`. `fixtures` es un `Record<"dominio.op", (params)=>data>`; lo que no está cae a `genericFallback` = `{mensaje:"Mock genérico para ...", params_recibidos, nota}`. Se levanta con `npm run mock` (`tsx mock/server.ts`, puerto `MOCK_PORT`=4000, key `MOCK_MCP_KEY`=`demo-key`).
- El dashboard testea contra el MCP real levantado como proceso hijo: `DASH/server/src/mcpGateway.integration.test.ts` (puertos 44100 mock / 48790 MCP, repo hermano `../MCP` o `ANEPSA_MCP_ROOT`; spawnea `node --import tsx mock/server.ts` y `src/httpServer.ts`).

### 1.4 Lista COMPLETA de tools de solo lectura y forma real de `data`

Fuente de las formas: los nodos Code de `MCP/n8n-workflows/WF-API-*.json` (extraídos), las vistas del dashboard (`DASH/web/src/lib/widgetViews.ts`) y `ESTADO-IMPLEMENTACION.md`. **Ojo:** `ESTADO-IMPLEMENTACION.md` está desactualizado (dice que `obs` está bloqueado, y `obs` se implementó el 2026-10-01); `README` del MCP/JSON del repo pueden estar desfasados de lo desplegado en n8n. Ejemplo visible: el nodo `CONV-08` proyecta `session_id telefono etapa etapa_detalle ultimo_evento_en`, pero `widgetViews.ts:137-160` (escrito contra producción) lee además `estado_fsm` y `sla`. **Antes de fijar schemas hay que sondear cada tool en vivo (solo lectura, solo la FORMA, nunca valores: contienen datos de clientes — ver README "Verificación manual pendiente").**

Leyenda de clase: **TS** = serie temporal (filas con un campo de tiempo), **AGG** = solo agregados/categorías (sin tiempo), **REG** = registro único (una fila/escalares), **TXT** = texto/catálogo sin sentido de gráfico, **STUB** = n8n devuelve `{mensaje:"TODO...", motivo_bloqueo}` hoy.

Convención de n8n: `data.items` + `data.total` en casi todas las listas.

| Tool | Clase | Forma real de `data` (resumen) | Campo(s) de tiempo | Dimensiones / medidas |
|---|---|---|---|---|
| `conversations__sessions_list` | TS | `{items:[{session_id,telefono,contact_id,etapa,etapa_detalle,estado_fsm,sla,excepcion,desenlace,iniciado_en,ultimo_evento_en,_id}], total_pagina, next_cursor, filtros_ignorados?, nota?}` (límite 500, paginado por cursor base64) | `iniciado_en`, `ultimo_evento_en` | dim: etapa, estado_fsm, sla, desenlace, excepcion; medida: conteo de filas |
| `conversations__sessions_get` | REG | `{found, session_id, telefono, contact_id, etapa, etapa_detalle, estado_fsm, sla, excepcion, desenlace, iniciado_en, ultimo_evento_en, total_turnos, conteo_por_tipo_evento:{<tipo>:n}}` | — | `conteo_por_tipo_evento` es mapa categoría→n |
| `conversations__sessions_timeline` | TS | `{found, session_id, total, items:[evento crudo de chatbot_eventos: tipo_evento,timestamp,payload{..},session_id,telefono]}` | `timestamp` | dim: tipo_evento |
| `conversations__sessions_history` | TS | `{found, session_id, total, mensajes:[{remitente,tipo,texto,timestamp}]}` | `timestamp` | dim: remitente, tipo |
| `conversations__sessions_state` | REG | `{found, session_id, etapa, etapa_detalle, estado_fsm, sla, excepcion, desenlace, commercial_tier, intencion_vigente:null, nota}` | — | — |
| `conversations__sessions_active` | TS | `{items:[{session_id,telefono,etapa,etapa_detalle,ultimo_evento_en,(estado_fsm,sla según producción)}], total, ventana_horas}` | `ultimo_evento_en` | dim: etapa, estado_fsm, sla |
| `conversations__intents_classifications` | TS | `{items:[{session_id,telefono,timestamp,intencion,razon}], total, nota}` (límite 500) | `timestamp` | dim: intencion |
| `conversations__intents_distribution` | AGG/TS | `{items:[{intencion, periodo|null, count}], total, group_by}`; con `group_by` (hour/day/week) `periodo` es un Date de `$dateTrunc` UTC → llega ISO CDMX | `periodo` (si hay `group_by`) | dim: intencion; medida: count |
| `conversations__intents_misroutes` | TS (anidado) | `{items:[{patron,session_id,telefono,turno_1:{timestamp,intencion},turno_2:{...},gap_ms}], total, sesiones_evaluadas, nota}` | `turno_1.timestamp` | dim: patron; medida: gap_ms |
| `conversations__intents_classify` | STUB | stub (bloqueada en n8n: acción en vivo) | — | — |
| `handoff__handoffs_list` | TS | `{items:[{tipo,id,cuerpo,owner_id,owner_nombre,creado_en}], total, next_cursor, nota}` (`creado_en` numérico epoch → se convierte a ISO por el sufijo `_en`) | `creado_en` | dim: tipo, owner_nombre |
| `handoff__handoffs_get` | REG | `{found, session_id, tarea:{..}|null, ticket:{..}|null}` | — | — |
| `handoff__handoffs_stats` | AGG | `{group_by:"motivo"|"sentimiento", items:[{motivo|sentimiento, count}], total_eventos, excluidos_sin_campo}` (la clave de la dimensión depende de `group_by`) | — | dim: motivo/sentimiento; medida: count |
| `handoff__handoffs_sentiment_trend` | TS | `{interval, items:[{periodo:"YYYY-MM-DD", sentimiento, count}], total_eventos, excluidos_sin_campo}` | `periodo` (UTC, ya string) | dim: sentimiento; medida: count |
| `handoff__handoffs_error_rate` | REG | `{total_sesiones, sesiones_handoff_error, tasa_handoff_error_pct, nota}` | — | medidas escalares |
| `handoff__handoffs_response_time` | REG | `{tareas_analizadas, tareas_sin_fecha_completado, tiempo_respuesta_promedio_ms, tiempo_respuesta_promedio_horas, metodo}` | — | medidas ms/h |
| `followup__followups_list` | TS | `{items:[{session_id,telefono,timestamp,payload{..libre..}}], total}` | `timestamp` | dim: según payload (libre) |
| `followup__followups_no_quote_sent` | TS | igual que `followups_list`, filtrado por supuesto de payload | `timestamp` | — |
| `followup__followups_missing_folio` | TS (débil) | `{items:[{deal_id,dealname,amount,deal_currency_code,hubspot_owner_id,owner_nombre,...}], total, next_cursor}` | (no pide `createdate`) | dim: owner_nombre; medida: amount |
| `followup__workorders_get` | REG | `{found, folio_ot, issue_key, resumen, estado, tipo, actualizado_en}` | — | — |
| `followup__workorders_status_timeline` | TS | `{...jira..., comunicaciones:[{timestamp, estado_comunicado, session_id}]}` | `timestamp` | dim: estado_comunicado |
| `intake__intakes_list` | TS | `{items:[{telefono,session_id,estado_informacion,ruta_cierre,proposito,area_detectada,faltantes[],intentos,estancamiento,actualizado_en,expediente{},checklist[],banderas}], total, next_cursor}` | `actualizado_en` | dim: estado_informacion, ruta_cierre, area_detectada; medida: intentos, estancamiento |
| `intake__intakes_get` | REG | expediente de una sesión | — | — |
| `intake__intakes_incomplete` | TS | similar a `intakes_list` filtrado | `actualizado_en` | — |
| `intake__exceptions_list` | TS | Mongo `excepcion != null` + fallback Data Table | (variable) | dim: excepcion |
| `intake__catalog_services` | TXT | `{area, hoja, total, items:[filas de Sheets]}` | — | — |
| `intake__catalog_services_search` | TXT | idem filtrado | — | — |
| `intake__routing_advisor` | REG | `{area, categoria, asesor...}` | — | — |
| `intake__intakes_checklist` | REG | `{disponible, checklist[], pendientes_detalle[], banderas, estado_informacion, ruta_cierre, ...}` | — | — |
| `crm__contacts_by_phone` / `by_email` | REG | `{found, contact_id, properties{..., owner_nombre}}` | — | — |
| `crm__contacts_summary` | REG | contacto+owner+deals+tickets+notas+tareas | — | — |
| `crm__contacts_conversations` | TS | notas HubSpot asociadas (proxy) | `timestamp` | — |
| `crm__owners_list` | TXT | `{total, items:[{id,email,firstName,lastName,slack_user_id}]}` | — | — |
| `crm__owners_slack` | REG | `{found, owner_id, slack_user_id, nombre}` | — | — |
| `crm__phone_normalize` | REG | normalización | — | — |
| `crm__contacts_notes_list` | TS | `{contact_id,total,items:[{note_id,cuerpo,timestamp}]}` | `timestamp` | — |
| `crm__contacts_tasks_list` | TS | `{items:[{task_id,subject,status,priority,timestamp}]}` | `timestamp` | dim: status, priority |
| `crm__contacts_calls_list` | TS | `{items:[{call_id,title,body,duration_ms,direction,disposition,timestamp}]}` | `timestamp` | dim: direction, disposition; medida: duration_ms |
| `crm__contacts_emails_list` | TS | `{items:[{email_id,subject,text,direction,status,timestamp}]}` | `timestamp` | dim: direction, status |
| `crm__tickets_list` | TS | `{items:[{ticket_id,subject,hs_pipeline_stage,hs_ticket_priority,createdate,hubspot_owner_id,owner_nombre}], total, next_cursor}` (`createdate` ISO UTC → CDMX) | `createdate` | dim: hs_pipeline_stage, hs_ticket_priority, owner_nombre |
| `crm__tickets_get` | REG | `{found, ticket_id, ...props, contact_ids[]}` | — | — |
| `crm__deals_list` | TS | `{items:[{deal_id,dealname,amount,dealstage,pipeline,closedate,folio_ot,hubspot_owner_id,deal_currency_code,owner_nombre,createdate?}], total, next_cursor}` | `closedate` (y `createdate` implícito en filtro, **no** en `properties`) | dim: dealstage, owner_nombre; medida: amount (en MXN o `deal_currency_code`) |
| `crm__deals_get` | REG | idem una fila | — | — |
| `crm__pipeline_stats` | AGG | `{total_deals_en_pagina, monto_total, moneda_detectada, deals_por_moneda:{MXN:n}, alerta_moneda_mixta, por_etapa:{<etapa>:{count,monto}}, pagina_completa, nota}` (agrega solo la 1.ª página de 100) | — | mapa etapa→{count,monto} |
| `faq__faq_search` | TXT | `{query,total,items:[{score,texto,metadata}]}` | — | score |
| `faq__faq_unanswered` / `faq__faq_coverage` | AGG (vacías hoy) | "honesta sin datos": `{items:[],total:0,nota}` | — | — |
| `plates__*` (5 lecturas: `plates_calculate`, `plates_catalog`, `plates_variants`, `plates_blocked`, `images_get_analysis`) | STUB | todas devuelven `{mensaje:"TODO...", params_recibidos, motivo_bloqueo}` ("producto nuevo") | — | — |
| `vehicles__*` (4 lecturas: `vehicles_calculate`, `vehicles_market_range`, `vehicles_purposes`, `vehicles_normalize`) | STUB | idem | — | — |
| `delivery__quotes_get`, `quotes_pdf`, `emails_list` | STUB | stub (no hay storage de cotizaciones / no existe `quote.emailed`) | — | — |
| `delivery__deliveries_list` | TS | `{rango:{desde,hasta,por_defecto}, total, sesiones, por_accion:{k:n}, por_desenlace:{k:n}, entregas:[{timestamp,session_id,telefono,accion,desenlace,respuesta}], truncado, nota}` (máx 200 filas) | `timestamp` | dim: accion, desenlace; mapas `por_accion`, `por_desenlace` |
| `delivery__quotes_time_to_quote` | REG | `{sesiones_analizadas, sesiones_completo_sin_cotizar, tiempo_a_cotizacion_promedio_ms, ..._horas, nota}` | — | ms/h |
| `obs__metrics_funnel` | REG (unpivot) | `{sesiones_totales, leads_identificados, leads_registrados_hubspot, cotizaciones_enviadas, tasa_lead_a_registro_pct, tasa_registro_a_cotizacion_pct, nota}` | — | escalares: para graficar como barras hay que "despivotar" las medidas |
| `obs__metrics_latency` | AGG (anidado) | `{rango, respuesta_por_mensaje:[{workflow,workflow_id,respuesta_por_mensaje:{cantidad,promedio_s,p50_s,p90_s,max_s}, descartadas_por_rafaga, muestra{ejecuciones_leidas,mas_antigua,parcial}, error?}], clasificacion_a_respuesta_por_ruta:{<ruta>:{cantidad,promedio_s,p50_s,p90_s,max_s}}, eventos_leidos, nota}` | — | dim: workflow / ruta; medidas p50_s, p90_s en segundos |
| `obs__metrics_handoff_rate` | AGG + TS | `{rango, sesiones, derivadas_a_humano, tasa_derivacion_pct, con_propuesta, por_intencion_inicial:{k:{sesiones,derivadas,tasa_pct}}, por_dia:{"YYYY-MM-DD":{sesiones,derivadas,tasa_pct}}, motivos_de_derivacion:{k:n}, nota}` (`por_dia` en hora CDMX) | clave de `por_dia` | mapas con clave = dimensión/tiempo |
| `obs__metrics_conversion` | STUB | stub (sin puente session↔deal) | — | — |
| `obs__errors_list` | TS | `{rango, total, por_workflow:{nombre:n}, errores:[{execution_id,workflow,workflow_id,inicio,fin,modo,nodo_con_error?,mensaje?}] (hasta 100), muestra{ejecuciones_con_error_leidas,parcial}, nota}` | `inicio`, `fin` | dim: workflow, modo, nodo_con_error |
| `obs__ai_runs` | TS (anidado) | `{rango, por_agente:[{agente,workflow_id,corridas,exitosas,fallidas,duracion{cantidad,promedio_s,p50_s,p90_s,max_s},usaron_modelo_de_respaldo,tasa_respaldo_pct,errores_modelo_principal:{msg:n},ultimas:[{execution_id,inicio,estado,duracion_ms,uso_respaldo,error_modelo_principal}],muestra{...},error?}], nota}` | `ultimas[].inicio` | dim: agente, estado; medidas corridas, fallidas, p50_s |
| `obs__flow_health` | REG | `{workflow_id, ejecuciones_contadas, exitosas, fallidas, tasa_error_pct, duracion_promedio_ms, rango_muestra{desde,hasta}, muestra_parcial, nota}` — **requiere `workflow_id`** | — | — |
| `obs__flow_failures` | TS | `{workflow_id, items:[{execution_id,iniciado_en,nodo_que_fallo,mensaje_error}], total, muestra_parcial}` — requiere `workflow_id` | `iniciado_en` | dim: nodo_que_fallo |
| `obs__flow_failure_hotspots` | AGG | `{workflow_id, ejecuciones_con_error_analizadas, items:[{nodo,fallas}], muestra_parcial}` — requiere `workflow_id` | — | dim: nodo; medida: fallas |
| `jira__projects_list`, `jira__issues_search`, `jira__issue_get`, `jira__issue_comments_list`, `jira__project_statuses` | `issues_search` y `issue_comments_list` son TS; resto TXT/REG | `issues_search`: `{items:[{key,summary,status,tipo,prioridad,asignado,proyecto,creado,actualizado}], total}` (requiere `jql`); comentarios `{items:[{autor,texto,creado}]}` | `creado`, `actualizado` | dim: status, tipo, prioridad, asignado |
| `confluence__spaces_list`, `pages_search`, `page_get`, `page_children_list` | TXT | `{items:[...], total}` / página | `actualizado` en `page_get` | — |
| `jobs__jobs_get`, `jobs__jobs_list` | STUB | stub | — | — |

**Respuesta a "qué devuelve series temporales y qué solo agregados":**
- **Series temporales reales** (tienen un campo de tiempo por fila o clave temporal): `sessions_list`, `sessions_active`, `sessions_timeline`, `sessions_history`, `intents_classifications`, `intents_distribution` (solo con `group_by`), `intents_misroutes`, `handoffs_list`, `handoffs_sentiment_trend`, `followups_list`, `followups_no_quote_sent`, `workorders_status_timeline`, `intakes_list`, `intakes_incomplete`, `crm_tickets_list`, `crm_deals_list`, `crm_contacts_{notes,tasks,calls,emails}_list`, `deliveries_list`, `obs_metrics_handoff_rate` (`por_dia`), `obs_errors_list`, `obs_ai_runs` (anidado), `obs_flow_failures`, `jira_issues_search`.
- **Solo agregados** (sin tiempo): `handoffs_stats`, `pipeline_stats`, `metrics_funnel`, `metrics_latency`, `obs_flow_failure_hotspots`, `obs_flow_health`, `handoffs_error_rate`, `handoffs_response_time`, `quotes_time_to_quote`.
- **Hoy STUB** (conviene excluirlas del builder o mostrarlas como "Próximamente"): 5 de `plates`, 4 de `vehicles`, `delivery__quotes_get/pdf/emails_list`, `obs__metrics_conversion`, `jobs__*`, `conversations__intents_classify`.
- Tool "con filtro de tiempo pero resultado agregado" (importante para el builder): casi todas aceptan `from`/`to` (`dateRange`); el rango del widget se manda por `buildWidgetArgs` (`DASH/web/src/lib/widgets.ts:29-39`) **solo si el `inputSchema` declara `from`/`to`**.

### 1.5 Datos de prueba (mock) vs realidad

`MCP/mock/fixtures.ts` solo curó ~30 ops y sus formas **divergen** de n8n:
- `conversations.sessions.active` mock → `{total, sesiones:[{session_id,telefono,intencion,subflujo,asesor,iniciada_en,ultima_actividad_en}]}`; n8n → `{items:[...], total, ventana_horas}` con `ultimo_evento_en`.
- `handoff.handoffs.stats` mock → `{agrupado_por, resultados:[{motivo,n}]}`; n8n → `{group_by, items:[{motivo,count}], total_eventos, excluidos_sin_campo}`.
- `crm.pipeline.stats` mock → `{total_deals, monto_total, por_etapa:[{etapa,n}]}`; n8n → `por_etapa` es un MAPA `{etapa:{count,monto}}`.
- `obs.metrics.funnel` mock → `{embudo:[{etapa,n}]}`; n8n → escalares.
- Las obs/delivery nuevas (`handoff_rate`, `latency`, `errors`, `ai_runs`, `deliveries`) caen a `genericFallback`.
Para tests de contrato hay dos caminos: (a) alinear el mock a las formas reales (recomendado, ver §6.4) o (b) validar los `outputSchema` contra fixtures propias de contrato en un test unitario aparte, y mantener el schema registrado tolerante (todo opcional + loose).

---

## 2. `outputSchema` + `structuredContent` con el SDK instalado

### 2.1 Versiones exactas

| Repo | `package.json` | Instalado (lockfile y `node_modules`) |
|---|---|---|
| MCP | `@modelcontextprotocol/sdk ^1.12.0`, `zod ^3.23.8` | SDK **1.30.0**, zod **3.25.76** |
| DASH | `@modelcontextprotocol/sdk ^1.12.0`, `zod ^3.23.8` | SDK **1.31.0**, zod **3.25.76** |

Los rangos `^1.12.0` permiten bajar a un SDK sin `registerTool`/`outputSchema` si alguien regenera el lockfile en otra máquina. Recomendación: subir el piso a `^1.30.0` en MCP y `^1.31.0` en DASH (es una línea y evita un fallo silencioso).

### 2.2 API del servidor (leída en `MCP/node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js`)

- `registerTool(name, config, cb)` (líneas 699-705) con `config = {title?, description?, inputSchema?, outputSchema?, annotations?, _meta?}`. `tool(...)` (657-695) **no tiene `outputSchema`** (pasa `undefined`).
- Firma del callback (`mcp.d.ts:250`): con `inputSchema` raw shape → `(args, extra)`; sin `inputSchema` → `(extra)`. Hoy el código distingue ambos casos con el `if (Object.keys(opDef.params).length > 0)` y habrá que conservar esa rama.
- `tools/list` (líneas 67-99): `outputSchema` se convierte con `toJsonSchemaCompat(obj, {strictUnions:true, pipeStrategy:'output'})`. **`outputSchema` debe ser un objeto** (`normalizeObjectSchema`: un `z.union` o `z.array` en la raíz hace que se omita). `annotations`, `_meta`, `title` se pasan tal cual.
- Conversión v3 (`zod-to-json-schema`): **no admite keywords custom**. Conversión v4 (`z4mini.toJSONSchema`, `target: draft-7`, `io: 'output'`): hace `Object.assign(result.schema, metadataRegistry.get(schema))` (`zod/v4/core/to-json-schema.js:504-507`) → `.meta({"x-role":"time"})` aparece en el JSON Schema de esa propiedad. `.meta()` existe en el classic de v4 (`zod/v4/classic/schemas.js:65-71`).
- **Gotcha de v4 `io:'output'`**: un `z.object({...})` sin `catchall` emite `additionalProperties:false` (`to-json-schema.js:214-218`). Eso hace que cualquier cliente que valide con Ajv (si cachea validadores) rechace campos extra que n8n agregue. Usar `z.looseObject({...})` (o `.catchall(z.unknown())`) en todos los objetos de salida.
- `z.record(z.string(), X)` emite `propertyNames` + `additionalProperties: <X>`: sirve para mapas tipo `por_dia`, `por_etapa`, `por_accion`.
- Mezcla de versiones: `inputSchema` (v3 raw shape de `opsCatalog`) y `outputSchema` (v4) se normalizan **por separado** (`objectFromShape` solo lanza si se mezclan dentro de la MISMA shape) → no hay conflicto. Para v4 pasar un `z.object/looseObject` ya construido (no una raw shape) para que `normalizeObjectSchema` lo reconozca por `_zod.def.shape`.

### 2.3 Validación en el servidor y en el cliente

Servidor (`mcp.js:100-143,185-207`), orden: validar input → ejecutar handler → `validateToolOutput`:
```js
if (!tool.outputSchema) return;
if (!('content' in result)) return;
if (result.isError) return;                       // los errores NO se validan
if (!result.structuredContent) throw McpError(InvalidParams, '...has an output schema but no structured content was provided');
const parseResult = await safeParseAsync(outputObj, result.structuredContent);   // solo valida; devuelve el result ORIGINAL (no stripea)
if (!parseResult.success) throw McpError(InvalidParams, 'Output validation error: Invalid structured content ...');
```
y el `catch` (135-142) transforma cualquier `McpError` en `{content:[{type:'text', text:<mensaje>}], isError:true}`.

Cliente (`DASH/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js:479-510`):
- `callTool` valida **solo si `_cachedToolOutputValidators` tiene la tool**, y eso se llena únicamente dentro de `listTools()` del MISMO `Client` (`cacheToolMetadata`, 528-559).
- Si hay validador: sin `structuredContent` y sin `isError` → lanza `McpError(InvalidRequest, "...has an output schema but did not return structured content")`; con contenido inválido → `McpError(InvalidParams, "Structured content does not match...")`.
- **En el dashboard hoy no pasa**: `withClient` crea un `Client` por operación y `callTool` nunca está precedido de `listTools` en ese cliente. Si en el futuro alguien reutiliza/cachea el cliente, empieza a validar y a exigir `structuredContent`.
- Ajv del cliente: `strict:false, validateFormats:true, validateSchema:false, allErrors:true` (`validation/ajv-provider.js:6-16`) → `x-*` y `$schema` draft-7 no rompen la compilación. `listTools` del dashboard (`mcpGateway.ts:29-39`) compila un validador por cada outputSchema: con ~70 tools es barato, pero conviene un test que lo ejercite.

### 2.4 Qué `structuredContent` devolver (compatibilidad hacia atrás)

Propuesta: **mantener `content[0].text` con el envelope exacto de hoy** (el dashboard actual y el chat IA siguen funcionando sin cambios) y **agregar `structuredContent` = el mismo envelope como objeto** (`{ok, data, error?, trace_id, took_ms?, job_id?}`):
```ts
return {
  content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
  structuredContent: result as Record<string, unknown>,   // objeto plano, JSON-serializable
  isError: !result.ok,
};
```
Ventajas: una sola fuente (`result`), `parseToolResult` actual sigue válido y el dashboard puede migrar a preferir `structuredContent`; el `outputSchema` describe el envelope y las anotaciones de filas viven bajo `data`.

Casos que **rompen el schema estricto** aunque `ok:true` (hay que decidir cómo se modelan):
1. **STUB**: `data = {mensaje:"TODO: implementar la op real ...", params_recibidos, motivo_bloqueo}` (el dashboard lo detecta en `toView`, `widgetViews.ts:68-70,428-431`).
2. **Error dentro de `data`**: `data = {error:"..."}` (`widgetViews.ts:432`; n8n lo hace cuando falla HubSpot/Jira/n8n API) y `data = {items:[], total:0, error:"..."}`.
3. **`found:false`**: `data = {found:false, session_id}` (sessions_get, handoffs_get, contacts_*, etc.).
4. **Fuente parcial**: `error` por elemento (`por_agente[i].error`, `respuesta_por_mensaje[i].error`).
5. **Campos `null`** abundan (`periodo:null`, `nota:null`, `tasa_pct:null`).
Soluciones (ver §6.1): **todo `optional()` + `nullable()` + `looseObject`** (un stub o un error siempre valida), o `z.union([real, stub, errorShape])` (el recorrido de anotaciones debe elegir la rama con `x-rows`). Para el builder, la validez "estricta" la garantiza un test unitario con fixtures de contrato, no el runtime.

Async (`202`): `n8nClient` devuelve `{ok:true, job_id, data: body}`; solo afecta a ops de escritura/`jobs` (ninguna de lectura con `outputSchema` real), así que no hay conflicto.

### 2.5 Impacto en tests de integración

- `mcpGateway.integration.test.ts` hace `callTool("conversations__sessions_active", {})` contra el mock y espera `ok===true`. Con `outputSchema` estricto y el mock actual (`{total, sesiones}`) el servidor devolvería `isError`. Con "todo opcional + loose" pasa; con schema estricto hay que alinear el fixture.
- `registerTools.test.ts` (fake `.tool`) debe reescribirse (ver §1.3).
- Agregar test: toda tool de la allowlist tiene `outputSchema`, todo `outputSchema` expone `x-rows` válido o `x-shape` declarado (REG/TXT/STUB), y cada fixture del mock valida contra su schema.

---

## 3. Dashboard servidor (`DASH/server/src`)

### 3.1 `toToolInfo` y `catalog`

`DASH/server/src/tools.ts`:
```ts
export type ToolInfo = { name; domain; description; inputSchema: Record<string,unknown>; readOnly: boolean; async: boolean };   // líneas 1-8
type McpTool = { name; description?; inputSchema?; annotations?: { readOnlyHint?: boolean } };                                  // 19-24
export function toToolInfo(tool: McpTool): ToolInfo { ... }                                                                      // 28-39
```
**Descarta `outputSchema`** (y `_meta`, `title`). Hay que sumar `outputSchema?: Record<string, unknown>` a `McpTool` y a `ToolInfo` y copiarlo. `ToolInfo` ya llega al front tal cual: `web/src/lib/types.ts:2` re-exporta los tipos de servidor (`export type { ToolInfo, ToolResult } from "../../../server/src/tools"`, solo tipos → se borran al compilar). Test existente a extender: `server/src/tools.test.ts` (4 tests de `toToolInfo`, 5 de `parseToolResult`).

Flujo: `mcpGateway.listTools()` (pagina con cursor, `mcpGateway.ts:29-39`) → `ToolService.getCatalog()` (`toolService.ts:37-48`: cache en memoria, TTL 60 s, `stale:true` si el MCP no responde y hay cache) → `GET /api/tools` (`app.ts:54-60`) → `Catalog = {tools, stale, fetchedAt}` en `App.tsx:44`.
Tamaño: 95 tools con `outputSchema` agrandan `GET /api/tools` (el catálogo ya viaja entero). Alternativa a evaluar: `GET /api/tools` sin outputSchema y `GET /api/tools/:name/schema`; más simple y suficiente: dejarlo inline y medir.

### 3.2 Montaje de rutas, auth y errores (`DASH/server/src/app.ts`)

- `createApp(deps: AppDeps): Hono` (línea 37); `AppDeps = {token, defaultModel, tools: ToolService<ChatResume>, llm, maxIterations?, secrets?}` (10-18). Las dependencias se inyectan (para tests con `app.request`).
- Auth: `app.use("/api/*", ...)` (48-52) compara `Authorization: Bearer <DASHBOARD_TOKEN>` con `timingSafeEqual`; `/api/health` va ANTES (46) y no pide auth. **Cualquier ruta nueva bajo `/api/` hereda la auth gratis.**
- Formato de errores: `c.json({ error: "<codigo_snake>", message?: "..." }, status)`: `unauthorized` 401, `invalid_body` 400 (con `message` opcional), `mcp_unavailable` 502, `llm_unavailable` 502, `unknown_tool` 404, `argsHash_required` 400. Los bodies se validan con zod `safeParse` + `.catch(() => ({}))` en `c.req.json()` (líneas 20-29, 63-64). Las respuestas con texto del upstream pasan por `jsonRedacted` (redacta secretos). Para boards no hay texto upstream → `c.json` alcanza.
- Los widgets del front **ejecutan tools por `POST /api/tools/:name/call`** (`app.ts:62-73`): ese endpoint ya hace cumplir `readOnly` en el servidor (`ToolService.call` → escritura devuelve 202 `approval_required`). El builder NO necesita una ruta de ejecución nueva: ejecuta N llamadas desde el navegador y corre el pipeline puro en el front (decisión del usuario).
- Dato de rendimiento: cada llamada abre un `Client` + transport nuevo (initialize + call + close, ≈3 round-trips HTTP al MCP), y el MCP a su vez llama a n8n (Mongo/HubSpot/API de n8n; `latency` lee hasta 250 ejecuciones por workflow). Un cruce de N tools = N llamadas en paralelo por widget por refresco. Hoy la pestaña Datos dispara 14 al cargar.

### 3.3 Config y dónde persistir el JSON compartido

`DASH/server/src/config.ts`: `loadConfig(env: Env): DashboardConfig` puro (testeable, `config.test.ts` con `loadConfig({...base})`). Campos: `mcpUrl, mcpKey, helmcodeApiKey, helmcodeBaseUrl, dashboardToken, host, port, defaultModel`. `REQUIRED = [MCP_HTTP_KEY, HELMCODE_API_KEY, DASHBOARD_TOKEN]`; `DASHBOARD_TOKEN` ≥ 16 chars. `index.ts` arma todo (`createMcpGateway`, `ToolService`, `createHelmcodeClient`, `createApp`) y escucha con `@hono/node-server`. Hoy **no hay ninguna persistencia** en el servidor (approvals son en memoria con TTL 5 min).

Propuesta (sin leer ningún `.env`): agregar `dataDir: string` a `DashboardConfig` (env opcional `DASHBOARD_DATA_DIR`, default `./data` resuelto contra `process.cwd()` en `index.ts`, no en `loadConfig`, para mantenerla pura), documentarlo en `env.example`, y agregar `data/` a `.gitignore` (hoy: `node_modules`, `dist`, `.env`, `*.log`, `.superpowers/`). En producción el directorio debe ser un volumen persistente (hoy el dashboard "escucha en loopback; para compartir: nginx con TLS delante", `README.md:20`).

Escritura atómica y concurrencia (un solo proceso Node):
- Escribir a `boards.json.tmp-<pid>-<rand>` y `fs.rename` sobre el destino (atómico en el mismo volumen; en Windows `rename` sobre archivo existente funciona pero puede dar `EPERM`/`EBUSY` por antivirus → reintentar 3-5 veces con backoff corto).
- Serializar todas las mutaciones con una cola de promesas (mutex en proceso): `let chain = Promise.resolve(); const run = f => (chain = chain.then(f, f))`.
- Concurrencia entre usuarios (equipo compartido, sin usuarios): **control optimista** con `version` entera por tablero (o `updatedAt`) y `PUT` con `If-Match`/`baseVersion`; `409 conflict` con el tablero actual si no coincide. Evita pisarse en silencio.
- Lectura al arrancar con validación zod; archivo corrupto → no pisarlo: renombrar a `boards.corrupt-<ts>.json` y arrancar vacío con log (nunca loguear contenido sensible).
- Backup simple: conservar `boards.json.bak` antes de cada `rename` (una generación).

---

## 4. Dashboard front (`DASH/web/src`)

### 4.1 Cómo funciona hoy la pestaña Datos

- `App.tsx`: pestañas `catalog|data|chat` (líneas 9-14), token gate (`TokenGate`), carga `GET /api/tools` y renderiza los tres paneles siempre montados pero `hidden` (91-99), con `ErrorBoundary` por panel y `visited` para montar perezosamente. Para agregar el builder: nueva pestaña o sub-vista dentro de "Datos" (decisión de UX: el usuario dijo "en la parte Datos").
- `views/DataView.tsx`: `DataView({catalog})` con selector `days` (24 h / 7 d / 30 d, líneas 90-103) y `WIDGETS.map(w => <WidgetCard .../>)` (grid `.widgets`). `WidgetCard` (12-87): busca `info` en el catálogo, mantiene `extra` (inputs como `workflow_id`) y estado `{phase: idle|loading|ok|error, result, message, at}`; `load()` (19-34) arma args con `buildWidgetArgs(info.inputSchema, lastDays(days), extra)`, llama `api('/api/tools/${widget.tool}/call', {method:'POST', body:{args}})`, descarta respuestas viejas con `requestId` (patrón anti-carrera a copiar) y bloquea si `!info.readOnly`.
- `lib/widgets.ts`: `Widget = {id,title,tool,inputs?}` y la lista `WIDGETS` (14 widgets, líneas 5-20), `lastDays`, `buildWidgetArgs`.
- `lib/widgetViews.ts`: `toView(widgetId, data) → View` donde `View = Part | unavailable | failed | empty | composite`, `Part = stats | bars | table`. Un `VIEWS` por id (intents, pipeline, funnel, sessions-active, handoff-response, latency, handoff-rate, errors, ai-runs, deliveries; las demás van a `generic`). Detecta stubs (`isTodoStub`) y errores (`data.error`) antes de mapear.
- `lib/dataShape.ts`: `detectShape(data) → empty|scalar|kv|table|bars` heurístico (listas ≤30 con 1 columna textual + 1 numérica → barras). **Es exactamente la heurística que el usuario quiere reemplazar por `outputSchema`**; conviene dejarla como fallback para tools sin schema y para el chat.
- `components/WidgetBody.tsx`: render sin librerías: `Stats`, `Bars` (barras CSS con `.bar-row/.bar-track/.bar-fill`), `Table` (`table.data`), `composite`. **Es el punto donde enchufar Recharts**: un nuevo `ChartView` para widgets del builder; los 14 widgets existentes pueden seguir con `WidgetBody` sin tocarse.
- `lib/format.ts`: `humanizeKey`, `formatNumber/Money/Duration/Value` (es-MX; `_pct` y `_ms` por sufijo). Reutilizable para ejes/tooltips (agregar `x-unit` → formateador: `mxn`→`formatMoney`, `ms`→`formatDuration`, `pct`→`%`, `s`→duración en segundos).
- `lib/api.ts`: `api<T>(path, {method, body})` con `Authorization: Bearer ${sessionStorage token}`, lanza `ApiError(status, body)`; `streamSse` para chat. Para boards: `api('/api/boards')`, `api('/api/boards/:id', {method:'PUT', body})`.
- `lib/types.ts` re-exporta tipos del servidor (solo tipos). **Los tipos del formato de boards deberían vivir en un módulo sin imports de Node** (ver §6.3) y reexportarse igual.

### 4.2 Estilos

Un solo CSS global: `web/src/styles.css` (importado en `main.tsx:4`). Variables en `:root` (`--bg --panel --text --muted --border --accent --ok --warn --bad` y fondos `*-bg`, `--code-bg`) con modo oscuro por `@media (prefers-color-scheme: dark)` (líneas 1-12). Clases ya disponibles: `.widgets` (grid `minmax(380px,1fr)`, 52), `.card`, `.widget`, `.filters`, `.field`, `.btn(.secondary|.danger)`, `.badge(.read|.write|.async)`, `.muted`, `.note`, `.parts`, `.stats/.stat`, `.bars`, `table.data`, `.table-wrap` (max-height 260px), `.widget-error`, `.unavailable`, `.banner(.bad)`. **Recharts necesita colores como valores concretos** (`stroke`/`fill`): usar `var(--accent)` funciona en atributos SVG vía `style`/`fill="var(--accent)"` en navegadores modernos, pero para series múltiples hace falta una paleta de ~6-8 colores con variantes claro/oscuro (definirla como variables `--series-1..8` en `:root` y en el bloque oscuro).

### 4.3 Sumar Recharts

- `recharts` no está en `package.json` ni en `node_modules`. Versiones verificadas con `npm view`: **2.15.4** (peer `react ^16..^19`, `react-dom ^16..^19`) y **3.10.1** (peer además `react-is ^16.8..^19`; requiere instalar `react-is@18` junto a React 18.3.1). Con React 18.3.1 y Vite 6.4.3 (lockfile) ambas sirven; 2.15.x es el camino de menor fricción (sin peer extra); 3.x es la línea mantenida (API de tooltips/ejes con cambios). **Pregunta abierta #4**.
- Vite: `web/vite.config.ts:17`:
  ```ts
  optimizeDeps: { include: ["react", "react-dom/client", "react/jsx-dev-runtime", "react-markdown", "remark-gfm"] },
  ```
  El comentario del archivo documenta el bug ("Outdated Optimize Dep → pantalla en blanco") cuando Vite descubre una dependencia tarde. **Agregar `"recharts"` a `include`** (y, si Vite se queja de dependencias transitivas CommonJS como `react-is`/`lodash`/`eventemitter3`, agregarlas con el formato `"recharts > lodash"`). Cargar el gráfico con `React.lazy` + `Suspense` reduce el bundle inicial (Recharts pesa ~300-400 KB min) sin cambiar el pre-bundling.
- Las pestañas siguen montadas (`hidden`), por lo que Recharts (`ResponsiveContainer`) mide 0×0 en una pestaña oculta: usar tamaño mínimo/`minWidth` o montar el gráfico solo cuando la pestaña esté visible (`visited` ya ayuda, pero `hidden` mantiene montado; ojo con el ancho 0).
- No se debe ejecutar `npm run build` (regla del usuario); verificación visual por `npm run dev:web` con el usuario.

---

## 5. Testing

Convenciones:
- Dashboard: `npm test` = `tsx --test "server/src/**/*.test.ts" "web/src/**/*.test.ts"` (glob, `package.json:10`); `npm run typecheck` = `tsc --noEmit -p tsconfig.json` (incluye `server/src`, `web/src`, `web/vite.config.ts`; `strict`, `moduleResolution: Bundler`, `jsx: react-jsx`, `types:["node"]`, `lib` con DOM).
- `node:test` + `node:assert/strict`, `test("título en español", ...)`, fixtures inline, sin mocks de frameworks. Imports: server usa `./x.js`; web usa `./x` sin extensión.
- Ejemplos a imitar: `web/src/lib/widgetViews.test.ts` (datos reales en el test → `toView` → asserts sobre `kind`), `web/src/lib/widgets.test.ts`, `web/src/lib/dataShape.test.ts`, `server/src/app.test.ts` (setup con `gateway`/`llm` falsos + `app.request`, helper `post`, `TOKEN`), `server/src/config.test.ts`, `server/src/tools.test.ts`, `server/src/mcpGateway.integration.test.ts` (procesos hijos reales).
- **No hay tests de componentes React** (no hay jsdom/RTL/vitest) y no se necesitan: hay que mantener los componentes finos y empujar TODA la lógica a funciones puras `.ts` en `web/src/lib` (un `.tsx` no se puede importar desde un test `.ts` ejecutado con tsx sin entorno DOM/JSX útil).
- Strict TDD está habilitado para el proyecto: test rojo primero por cada función pura.

Qué se puede testear como puro (todo en `web/src/lib/`, sin React ni red):
1. `schemaRoles` / `extractRowSets(outputSchema)`: recorre el JSON Schema y devuelve `RowSet[]` con `path`, `kind: "array"|"map"|"record"`, columnas `{path,name,role,unit,grain}`; casos: `items[]`, mapa `por_dia`, mapa de escalares `motivos_de_derivacion`, anidado `respuesta_por_mensaje[].respuesta_por_mensaje.p50_s`, schema sin `x-rows` (→ no apto), `anyOf` con `null`.
2. `flattenRows(data, rowSet)`: array de objetos/mapas → filas planas con claves punteadas, `null` preservado, mapa → fila con columna clave.
3. `classifyColumns` / `bucketTime(value, grain)`: ISO con offset CDMX → `"YYYY-MM-DDTHH"` / `"YYYY-MM-DD"` / lunes-de-semana tomando el reloj local del string (sin `Date`/zona), `YYYY-MM-DD` ya diario, grano más fino que la fuente → aviso.
4. `aggregate(rows, key, measures, agg)`: sum/avg/count/min/max/count-distinct; `null` ignorado; unidades preservadas.
5. `outerJoin(sources[], keyKind)`: full outer join N-ario, huecos `null`, prefijo por fuente, orden estable (tiempo ascendente, dimensión por valor total desc), avisos: fuente sin la dimensión, parcial/truncado, sin coincidencias entre fuentes.
6. `detectPartial(data, outputSchema)`: `muestra.parcial`, `muestra_parcial`, `truncado`, `pagina_completa===false`, `next_cursor != null`, `total >= limit`.
7. `buildChartModel(joined, chartType, config)` → modelo agnóstico de Recharts (`series[]`, `xKey`, `categories`, torta con "otros"), `formatByUnit(value, unit)`.
8. `validateWidgetConfig(config, catalog)` (herramienta existe, `readOnly`, rowSet/medidas existen en el schema, N máximo de fuentes).
9. Servidor: `BoardStore` (in-memory y archivo con directorio temporal `node:os.tmpdir()` + `fs.mkdtemp`), `boardSchema` (zod), rutas `/api/boards*` con `app.request` (401 sin token, 400 `invalid_body`, 404, 409 conflicto de versión), escritura atómica (simular fallo entre tmp y rename), `loadConfig` con `DASHBOARD_DATA_DIR`.
10. MCP: contrato de schemas (ver §2.5), `structuredContent` presente en el handler (con un `n8n` falso inyectado — hoy `registerTools` llama a `callN8n` directo importado, sin inyección; un test con servidor mock real o `mock.method(globalThis, 'fetch', ...)` de `node:test` evita refactorizar).

---

## 6. Riesgos, preguntas abiertas y alternativas

### 6.1 Formato de `x-role` / `x-rows` (mayor incertidumbre)

Definiciones pedidas por el usuario: por propiedad `x-role: "time"|"dimension"|"measure"`, `x-unit` (mxn|count|pct|ms|…), `x-rows` (ruta al array/mapa con las filas).

Cómo declararlo (todas mediante `.meta()` de zod v4):

**Opción A — `x-rows` como ruta en la raíz de `data`** (literal a lo pedido):
```json
"data": { "type":"object", "x-rows": [ {"id":"por_dia","path":"por_dia","kind":"map","key":{"name":"dia","x-role":"time","x-grain":"day"}} ], "properties": {...} }
```
Pros: un lugar único; fácil de listar. Contras: duplica la estructura (la ruta puede desincronizarse del schema), hay que parsear paths con `[]`/`{}`; para objetos anidados es frágil.

**Opción B — marcador en el nodo** (recomendada): el nodo que contiene las filas lleva `"x-rows": {"id":"por_dia","label":"Por día"}` y, si es un mapa (`additionalProperties`), declara cómo se llama la clave `"x-key": {"name":"dia","x-role":"time","x-grain":"day"}`. El recorrido (`extractRowSets`) calcula la `path` solo (`data.por_dia`). Pros: imposible desincronizar, se compone con `.meta()` sobre `z.array(...)`/`z.record(...)`, soporta varios row sets por tool (`handoff_rate`: `por_dia`, `por_intencion_inicial`, `motivos_de_derivacion`; `latency`; `deliveries`). Contra: "la ruta" no está escrita en el schema, se deriva.

**Opción C — anotaciones fuera del schema** (`registerTool({_meta: {"anepsa/widget": {...}}})`): evita zod v4 y no ensucia el schema, pero el usuario pidió anotaciones por propiedad y se pierde el vínculo con el tipo.

Recomendación: **B**, con `extractRowSets` devolviendo también la ruta para cumplir "ruta al array/mapa" en el modelo de datos y en la persistencia (`rowSet: "data.por_dia"`). **Pregunta abierta #1**: ¿B está OK o se exige literalmente la forma A?

Otros puntos del formato a decidir:
- `x-role` extra para flags de calidad (`x-role:"partial-flag"`/`x-flag:"truncated"`) para los avisos de muestra parcial; sin ellos `detectPartial` queda hardcodeado por nombres de campo (`muestra.parcial`, `truncado`, `pagina_completa`, `next_cursor`).
- Tools REG con escalares (funnel): `x-rows: {kind:"record"}` + opción "despivotar medidas" en el builder; sin ello el funnel no se grafica.
- Mapas de escalares (`motivos_de_derivacion`, `por_accion`): `x-key` (dimensión) + `x-value` (medida con `x-unit`).
- Valor de `x-unit`: lista cerrada (`count|pct|mxn|ms|s|h|score`) para `formatByUnit`; `x-agg-default` por medida (las tasas no se suman: `pct` ⇒ avg ponderado imposible sin denominador; ver 6.5).
- `x-grain` para columnas de tiempo ya bucketizadas (`day`/`week`/`hour`) → si el usuario pide grano más fino, aviso.

### 6.2 Dónde vive el join y el pipeline

| Enfoque | Pros | Contras | Esfuerzo |
|---|---|---|---|
| **1. Todo en el navegador (`web/src/lib`)** — decisión del usuario | Funciones puras testeables; sin ruta nueva; reutiliza `/api/tools/:name/call` y su guardia `readOnly`; cero lógica de negocio en servidor | N round-trips del navegador por widget; cada visitante repite las llamadas; sin caché compartida | Medio |
| 2. Servidor ejecuta el widget (`GET /api/widgets/:id/data`) | Caché compartida, una llamada por widget, límites de concurrencia | Mover el pipeline puro a un módulo compartido; más superficie y tests de servidor; salir de la decisión tomada | Alto |
| 3. Híbrido: pipeline puro en módulo compartido, ejecución en navegador, **caché + dedupe de llamadas idénticas** en `ToolService` (TTL corto, clave `tool+hash(args)`) | Mantiene decisión 1; reduce carga sobre n8n y MCP; barato | Cuidado con rangos relativos (`lastDays` usa `now` → los args cambian en cada llamada: hay que redondear `from/to` al minuto/hora para que la clave de caché coincida) | Medio |

Recomendación: **1 como base y 3 como mejora** (caché de lecturas en servidor con `from/to` redondeados). Riesgo cuantificado: un cruce de 3 tools × 5 widgets = 15 llamadas por refresco; `metrics_latency`/`ai_runs` son pesadas (leen ejecuciones de la API de n8n).

### 6.3 Formato del JSON de tableros

Propuesta (versionada, compartida, solo CONFIGURACIÓN):
```json
{
  "version": 1,
  "boards": [{
    "id": "b_8f2a", "name": "Operación del bot", "version": 7, "updatedAt": "2026-10-02T15:04:05-06:00",
    "widgets": [{
      "id": "w_91c3", "title": "Derivación vs. latencia por día",
      "chart": "line",                       // bar | line | pie | table
      "range": { "kind": "relative", "days": 7 },
      "key": { "kind": "time", "grain": "day" },     // o { "kind": "dimension", "by": "intencion" }
      "sources": [
        { "alias": "a", "tool": "obs__metrics_handoff_rate", "args": {}, "rowSet": "data.por_dia",
          "measures": [{ "path": "tasa_pct", "agg": "avg", "label": "Tasa de derivación" }] },
        { "alias": "b", "tool": "obs__errors_list", "args": {}, "rowSet": "data.errores",
          "timePath": "inicio", "measures": [{ "path": "*", "agg": "count", "label": "Errores" }] }
      ],
      "layout": { "order": 3, "span": 1 }
    }]
  }]
}
```
- Rangos **relativos** (días) y no fechas absolutas: de lo contrario el widget "envejece". Los args de la tool NO deben incluir `from/to` (los inyecta `buildWidgetArgs` según el schema).
- `rowSet` es la ruta derivada de `x-rows` (ver 6.1); si un día cambia el schema, `validateWidgetConfig` marca el widget como "obsoleto" en vez de romper el tablero.
- Límites en el schema de zod del servidor: tablero ≤ 50 widgets, widget ≤ 6 fuentes, strings acotados, `args` acotados en tamaño; rechazar tools que no estén en el catálogo como `readOnly` (validación en `PUT`; se re-valida al ejecutar porque el servidor ya lo exige).
- Tipos/zod del formato: ponerlos en un módulo **sin imports de Node** (por ejemplo `shared/boardSchema.ts` o `server/src/boardSchema.ts` puro) para que el front los reuse (`export type`) igual que hoy `types.ts` reexporta tipos del servidor. Un import de runtime desde `web` a `server/src/...` funcionaría en Vite (carpeta dentro del repo) pero arrastra riesgo de bundlear `node:*` si el módulo crece: evitarlo.

Alternativas de almacenamiento: (a) **un solo `boards.json`** (simple; el mutex en proceso lo cubre; conflicto = todo el archivo) — recomendada para el volumen esperado; (b) **un archivo por tablero** `data/boards/<id>.json` (conflictos acotados; listado = readdir); (c) SQLite (`better-sqlite3`, dependencia nativa) — sobredimensionado, evitar. **Pregunta abierta #2**: ¿concurrencia optimista con `version` + 409 o "último gana"?

### 6.4 Estrategia de migración de las tools actuales (outputSchema por tool)

| Enfoque | Descripción | Pros | Contras |
|---|---|---|---|
| **1. Big bang** | Registrar `outputSchema` en las 69 lecturas de una vez | Consistente; el builder lista todo | Mucho trabajo de sondeo; las ~15 STUB y las tools "libres" (`followups` con payload libre, Mongo) quedan con schemas dudosos; riesgo de romper `main` (deploy automático) |
| **2. Incremental por prioridad** (recomendada) | Helper `outputContracts.ts` + `registerTool` para todas; tools sin contrato declarado usan un schema "opaco" (`x-shape:"opaque"`) y el builder las oculta/avisa. Orden: (1) las 10 de los widgets actuales (`widgets.ts`) — formas conocidas, ya hay tests con datos reales; (2) `handoff_sentiment_trend`, `intents_distribution`, `deliveries_list`, `errors_list`, `sessions_list`, `tickets_list`, `deals_list`; (3) resto | Entrega valor temprano y se prueba el pipeline con datos que ya conocemos; reversible | Dos modos coexistiendo (con y sin contrato) |
| 3. Schema derivado de muestra (inferencia offline sobre respuestas reales) | Script que sondea y propone el schema | Rápido | Es la heurística que el usuario rechazó; manda a `outputSchema` formas accidentales; datos de clientes en juego |

Recomendación: **2**, con test de exhaustividad (cada lectura está en `CONTRACTED` o en `OPAQUE` explícita, igual que `readOnlyOps.test.ts`). Para tests de contrato: **alinear `mock/fixtures.ts` a las formas reales** de las tools contratadas (hoy divergen, ver §1.5) y agregar fixtures para obs/delivery; luego el test valida cada fixture contra su schema.

### 6.5 Riesgos técnicos

1. **STUB/errores con `ok:true` rompen la validación del SDK** (§2.4): sin "todo opcional + loose" o `union`, el dashboard pierde los avisos "Próximamente"/"n8n no pudo leer".
2. **`additionalProperties:false` de zod v4 en output** (§2.2): usar `looseObject`; si no, un cliente que cachee validadores rechazará campos nuevos de n8n.
3. **Timestamps ya convertidos a string CDMX**: los schemas deben tipar `string`; bucketing por reloj local del string. `intents_distribution` con `group_by` devuelve `periodo` = `$dateTrunc` UTC convertido a CDMX → "2026-10-01T18:00:00-06:00" para el día UTC 2026-10-02: **bucket de día corrido**; no re-bucketizar esas fuentes por día CDMX sin avisar. Mismo problema de huso en `handoffs_sentiment_trend` (`periodo` UTC `YYYY-MM-DD`) vs `handoff_rate.por_dia` (CDMX): al cruzarlas por día, quedan desfasadas hasta 6 h. Documentar como aviso.
4. **Tasas y promedios no se agregan bien** (`tasa_pct`, `p50_s`, `promedio_s`): sumar es incorrecto; el `x-unit: pct` debe forzar `avg` por defecto, y la agregación entre buckets sin denominador es aproximada (aviso).
5. **Cruce sin sentido** (aceptado por el usuario): full outer join con huecos `null`; en líneas, `connectNulls=false`; avisos explícitos ("la fuente B no tiene la dimensión X", "muestra parcial", "sin coincidencias entre fuentes").
6. **Datos truncados/parciales silenciosos**: `sessions_list` ≤500, `deliveries_list` ≤200, `errors_list` ≤100, `pipeline_stats` solo 1.ª página, `latency` solo últimas 250 ejecuciones por workflow, `intents_classifications` ≤500. Sin un flag declarado en el schema, el aviso depende de nombres hardcodeados.
7. **Cardinalidad**: torta/barras con muchos valores (sessions por teléfono) → tope y "Otros"; tabla limitada (ya hay `max-height: 260px`, `slice(0,50)`).
8. **Tools que requieren args** (`workflow_id`, `jql`, `session_id`, `folio_ot`, `contact_id`): el builder necesita formulario de args desde `inputSchema` (ya existe `web/src/lib/schemaForm.ts` + `components/ToolForm.tsx` que generan campos desde el schema; reutilizable). Persistir los args del widget.
9. **Deploy automático del MCP en `main`** y `dist/`: el flujo de `start:http` usa `dist/`; sin recompilar no hay outputSchema (igual que pasó con `readOnlyHint`, `env.example` lo advierte). Trabajar en rama y mergear junto con los tests; coordinar que el dashboard tolere un MCP viejo (sin `outputSchema`): el builder debe mostrar "esta tool aún no declara contrato".
10. **SDK**: piso `^1.12.0` en `package.json` vs `registerTool` (requiere versión reciente); además DASH está en 1.31.0 y MCP en 1.30.0 (desalineadas). Subir pisos.
11. **Seguridad**: tableros compartidos con un único token → cualquiera con el token edita/borra. Mitigar con `version`/409, backup `.bak`, límites de tamaño y validación zod; la config solo referencia tools de lectura (se re-valida al ejecutar porque `ToolService.call` ya devuelve 202 `approval_required` para escrituras). No persistir datos de clientes: solo configuración.
12. **Recharts oculto en pestaña `hidden`**: `ResponsiveContainer` ancho 0 (ver §4.3). Probar en `dev:web` con el usuario (no se puede buildear).
13. **`Client` efímero**: si se refactoriza `mcpGateway` para reutilizar el cliente (por rendimiento), activará la validación del cliente y la exigencia de `structuredContent` (§2.3): decisión consciente.
14. **Windows**: `fs.rename` atómico con posibles `EPERM`; rutas `path.resolve`; los tests deben limpiar el directorio temporal.

### 6.6 Preguntas abiertas (para confirmar con el usuario antes de `sdd-propose`)

1. ¿`x-rows` como marcador en el nodo con ruta derivada (Opción B) o como ruta literal en la raíz (A)?
2. Concurrencia de tableros: `version` + 409 (recomendado) vs "último gana".
3. ¿Las tools STUB y las de payload libre quedan fuera del builder hasta tener contrato (recomendado) o se listan como "Próximamente"?
4. Recharts 2.15.x (sin `react-is`, estable con React 18) vs 3.10.x (línea actual).
5. ¿Se agrega `x-role`/`x-flag` para marcar campos de "muestra parcial/truncado" (más limpio) o se hardcodean los nombres conocidos?
6. Despivotar escalares (funnel, error_rate): ¿entra en el alcance inicial?
7. ¿El builder vive como nueva pestaña "Constructor" o como sub-vista dentro de "Datos"? (el usuario dijo "parte Datos")
8. Subida de pisos del SDK (`^1.30.0` MCP / `^1.31.0` DASH): ¿OK?
9. ¿Se aprueba sondear las tools en vivo (solo FORMA de la respuesta) para fijar los schemas de la fase 2/3? (el README exige permiso explícito para tocar n8n de producción)

---

## 7. Áreas afectadas (archivos concretos)

MCP (`C:\Users\Thomas\Desktop\Lambda\Anepsa\MCP`):
- `src/registerTools.ts` — migrar `server.tool` → `server.registerTool`, devolver `structuredContent`, enchufar `outputSchema` por tool.
- `src/outputContracts.ts` (nuevo) — helpers de zod v4 (`time(grain)`, `dimension()`, `measure(unit)`, `rowsArray()`, `rowsMap()`, envelope) + tabla `tool → schema`.
- `src/opsCatalog.ts` — posible campo `output?` por op, o una tabla paralela (evita tocar `params` v3).
- `src/readOnlyOps.ts` — sin cambios; nuevo test de exhaustividad contra él.
- `src/registerTools.test.ts` — reescribir (fake `registerTool`).
- `src/outputContracts.test.ts` (nuevo) + **agregar a la lista de `npm test`** en `package.json:15`.
- `mock/fixtures.ts` — alinear formas a n8n real y sumar obs/delivery.
- `package.json` — piso de SDK.

Dashboard (`C:\Users\Thomas\Desktop\Lambda\Anepsa\Dashboard-MCP`):
- `server/src/tools.ts` — `outputSchema` en `McpTool`/`ToolInfo`; `parseToolResult` prefiere `structuredContent`.
- `server/src/mcpGateway.ts` — sin cambios funcionales (solo tipos).
- `server/src/app.ts` — rutas `/api/boards*`, dep `boards: BoardStore`.
- `server/src/boards.ts`/`boardStore.ts` (nuevos) + tests; `server/src/config.ts` (+`dataDir`) y `config.test.ts`; `server/src/index.ts` (cablear store).
- `.gitignore` (+`data/`), `env.example` (+`DASHBOARD_DATA_DIR`), `README.md`.
- `web/src/lib/` (nuevos, puros, con `.test.ts`): `rowSets.ts`, `flatten.ts`, `timeBuckets.ts`, `aggregate.ts`, `join.ts`, `partial.ts`, `chartModel.ts`, `boardTypes.ts`, `validateWidget.ts`.
- `web/src/components/` (nuevos, finos): `ChartView.tsx` (Recharts), `WidgetBuilder.tsx`, `ToolPicker.tsx`, reutilizar `ToolForm.tsx`.
- `web/src/views/DataView.tsx` (+ tableros, `BuilderView`), `web/src/App.tsx` (si hay pestaña nueva), `web/src/lib/api.ts` (helpers de boards).
- `web/src/styles.css` (+ paleta de series y clases del builder), `web/vite.config.ts` (`optimizeDeps.include` + `recharts`), `package.json` (+`recharts`, y `react-is` si 3.x).

---

## 8. Recomendación

Camino: **contrato en el MCP primero (incremental, con tools de widgets actuales)**, pipeline puro con TDD en `web/src/lib`, persistencia JSON atómica con `version` en el servidor, Recharts 2.15.x con `optimizeDeps.include`. Orden sugerido para el proposal/tasks:
1. MCP: helpers de contrato + `registerTool` + `structuredContent` + tests (rama, no `main`).
2. Dashboard server: `outputSchema` en `ToolInfo`, `parseToolResult` con `structuredContent`.
3. Pipeline puro (rowSets → flatten → buckets → aggregate → join → chartModel) con tests rojos primero.
4. `BoardStore` + rutas + config + tests.
5. UI del builder + `ChartView` + Recharts + estilos.
6. Contratos para el resto de las lecturas.

## 9. Listo para propuesta

Sí, con las preguntas de §6.6 (la 1, 2, 3 y 9 condicionan el diseño; el resto tiene recomendación por defecto). Lo único no verificado por ejecución es el comportamiento en runtime del SDK con `zod/v4` + `.meta()` (verificado por lectura de fuente) — conviene que la primera tarea del apply sea un test rojo que lo demuestre con `InMemoryTransport` de `@modelcontextprotocol/sdk/inMemory.js`.
