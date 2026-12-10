# Formas reales de las tools de solo lectura (producción)

Sondeo del 2026-10-02 contra `https://mcpbot.anepsa.com.mx/mcp`. Solo se registró la **forma** (claves y tipos), nunca valores.

- Catálogo: 95 tools; 82 `readOnly`; 81 `readOnly` y no asíncronas (la excepción es `vehicles__vehicles_market_range`, asíncrona, no se llamó). 13 son de escritura y no se tocaron.
- Sondeadas: 39. Con `ok:true`: 38. Con `ok:false`: 1. Saltadas por requerir dato: 42.
- Args usados: `from` = hace 7 días (ISO) y `to` = ahora (ISO) solo si el schema los declara. `limit`/`page_size` en 5 cuando existe. Nada más.
- Envelope observado: `{ ok, data, trace_id, took_ms }`. Cuando `data` es `{}` el envelope viene sin `took_ms`. En el único error, el envelope trae `ok:false` y `error` (sin `data` útil).
- Latencia por llamada: 1,6 a 4,5 s.

Leyenda: tiempo / dimensión / medida es mi propuesta. "Serie" = serie temporal; "agregado" = números sueltos o por categoría; "lista" = filas.

## Patrones transversales

1. **Listas** vienen como `{ items: array<obj>, total: int, ... }`. Paginadas: `next_cursor: string|null`. Sin paginar: `total` solo. `total` a veces es el total de la página (ej. `sessions_list.total_pagina`).
2. **Rango**: las tools de `obs__*` y `delivery__deliveries_list` devuelven `rango: { desde: iso, hasta: iso, por_defecto: boolean }`.
3. **Mapas dinámicos** (clave = categoría o fecha, valor = objeto o número): `por_etapa`, `por_dia`, `por_workflow`, `por_accion`, `por_desenlace`, `motivos_de_derivacion`, `por_intencion_inicial`, `clasificacion_a_respuesta_por_ruta`, `deals_por_moneda`, `errores_modelo_principal`. Un `outputSchema` fijo no puede enumerar claves: hay que usar `additionalProperties`.
4. **Flags de muestra**: `muestra: { parcial: boolean, ... }` (latency, errors, ai_runs), `truncado: boolean` (deliveries), `pagina_completa: boolean` (pipeline), `nota: string|null`.
5. **Stubs**: `{ mensaje: string, params_recibidos: object, motivo_bloqueo: string }` con `ok:true`. No se confirma el prefijo "TODO" de `mensaje` porque no se registraron valores; la forma coincide con lo que `widgetViews.isTodoStub` espera.
6. **`{}` vacío con `ok:true`**: `handoffs_sentiment_trend`, `followups_list`, `followups_no_quote_sent`, `contacts_summary` devuelven `data = {}` (sin `took_ms`).
7. **Error dentro de `ok:true`**: `confluence__spaces_list` devuelve `data: { items: [], total, error: string }`.
8. **Campos que parecen ser nulos siempre en la muestra** (tipo observado `null`; en el schema conviene `["string","null"]`): `contact_id`, `desenlace`, `etapa_detalle`, `excepcion` (sessions), `nota`, `creado_en`, `next_cursor`, `hs_ticket_priority`, `hubspot_owner_id`, `owner_nombre` (tickets), `folio_ot`, `banderas`, `periodo`, `group_by`, `tiempo_a_cotizacion_promedio_*`.
9. Números: enteros y flotantes se mezclan en el mismo campo según la muestra (ej. `tasa_pct`, `p50_s`, `monto`). Usar `number`, no `integer`.
10. `amount` en deals viene como **string**, no number.
11. Fechas ISO en: `iniciado_en`, `ultimo_evento_en`, `timestamp`, `createdate`, `closedate`, `hs_lastmodifieddate`, `actualizado_en`, `inicio`, `fin`, `mas_antigua`, `rango.*`. Las claves de `por_dia` son `YYYY-MM-DD`.
12. Claves de `por_etapa` en pipeline: mezcla de ids numéricos de HubSpot y nombres internos (`qualifiedtobuy`, `closedwon`, `closedlost`).
13. Teléfonos aparecen como `telefono: string` en sessions, intents_classifications, intakes, deliveries. Son datos personales: el widget de tabla ya los muestra; considerar enmascarar.

## Detalle por tool

### conversations__sessions_list
- Args: from, to, limit=5. Respuesta ~1,8 KB (5 items). Lista paginada.
- `data`: `{ items: [{ _id:string, session_id:string, contact_id:null, desenlace:null, estado_fsm:string, etapa:string, etapa_detalle:null, excepcion:null, iniciado_en:iso, sla:string, telefono:string, ultimo_evento_en:iso }], total_pagina:int, next_cursor:string }`
- Valores observados de negocio: estado_fsm = CLASIFICADO; etapa = SERVICIO, CIERRE; sla = SLA_OK, SLA_WARNING, SLA_BREACHED.
- Tiempo: iniciado_en, ultimo_evento_en. Dimensión: estado_fsm, etapa, sla. Medida: conteo de filas.
- Sin flags de muestra. Sin stub.

### conversations__sessions_active
- Args: ninguno. ~1,5 KB (4 items). Lista.
- `data`: `{ items: [<misma fila que sessions_list>], total:int, ventana_horas:int }`
- Mismas dimensiones. Nota: acá es `total`, allá `total_pagina`.

### conversations__intents_classifications
- Args: from, to. ~22 KB (68 items, sin límite declarado). Lista.
- `data`: `{ items: [{ session_id:string, telefono:string, timestamp:iso, intencion:string, razon:string }], total:int, nota:null }`
- Intenciones observadas: SERVICIO, CIERRE (y FAQ en otras tools). Tiempo: timestamp. Dimensión: intencion. Medida: conteo.
- `razon` es texto libre largo.

### conversations__intents_distribution
- Args: from, to. ~0,3 KB. Agregado.
- `data`: `{ items: [{ intencion: string|null, periodo:null, count:int }], total:int, group_by:null }`
- Hay una fila con `intencion:null`. Intenciones observadas: SERVICIO, FAQ, CIERRE.
- Dimensión: intencion. Medida: count. `periodo` sin uso por ahora (posible serie con group_by).

### conversations__intents_misroutes
- Args: from, to. ~0,3 KB. Vacío en el rango.
- `data`: `{ items: [] (forma de item no observada), total:int, sesiones_evaluadas:int, nota:string }`

### handoff__handoffs_list
- Args: from, to, limit=5. ~0,6 KB (1 item). Lista paginada.
- `data`: `{ items: [{ tipo:string, id:string, cuerpo:string, owner_id:string, owner_nombre:string, creado_en:null }], total:int, next_cursor:null, nota:string }`
- `tipo` observado: tarea. `creado_en` nulo en la muestra, por lo que no sirve como eje temporal hoy.

### handoff__handoffs_stats
- Args: from, to. ~0,2 KB. Agregado, vacío en el rango.
- `data`: `{ group_by:string, items: [] (forma no observada), total_eventos:int, excluidos_sin_campo:int }`

### handoff__handoffs_sentiment_trend
- Args: from, to (también declara `interval`, no usado). `data = {}` (vacío). Posible serie, forma real no observada.

### handoff__handoffs_error_rate
- Args: from, to. ~0,2 KB. Agregado.
- `data`: `{ total_sesiones:int, sesiones_handoff_error:int, tasa_handoff_error_pct:number, nota:null }`
- Medidas: las tres. Sin dimensión.

### handoff__handoffs_response_time
- Args: from, to, limit=5. ~0,4 KB. Agregado.
- `data`: `{ tareas_analizadas:int, tareas_sin_fecha_completado:int, tiempo_respuesta_promedio_ms:int, tiempo_respuesta_promedio_horas:number, metodo:string }`
- Coincide con `handoffResponse` en widgetViews.

### followup__followups_list y followup__followups_no_quote_sent
- Args: from, to. `data = {}` en ambas. Forma real no observada (posible vacío en el rango; puede que el stub devuelva objeto vacío).

### followup__followups_missing_folio
- Args: limit=5 (sin from/to). ~1,9 KB. Lista paginada de deals.
- `data`: `{ items: [{ deal_id, amount:string, createdate:iso, deal_currency_code, dealname, dealstage, hs_lastmodifieddate:iso, hs_object_id, hubspot_owner_id, pipeline, owner_nombre }], total:int, next_cursor:string }` (todos `string` salvo lo indicado)
- Tiempo: createdate. Dimensión: dealstage, pipeline, owner_nombre. Medida: amount (string numérico).

### intake__intakes_list
- Args: from, to, limit=5. ~8 KB (5 items). Lista paginada, filas pesadas.
- `data`: `{ items: [{ telefono, session_id, estado_informacion, ruta_cierre, proposito, area_detectada (string), faltantes: array<string>, intentos:int, estancamiento:int, actualizado_en:iso, expediente: mapa de ~35 claves string, checklist: array (vacío), banderas:null }], total:int, next_cursor:string }`
- `expediente` es un mapa abierto con datos del cliente: no exponer como tal. Dimensión: ruta_cierre, proposito, area_detectada. Medida: intentos, estancamiento.

### intake__intakes_incomplete
- Args: from, to. ~3 KB (9 items). Lista.
- `data`: `{ items: [{ telefono, session_id, ruta_cierre, faltantes: array<string> (1 a 5), motivo_decision:string, intentos:int, estancamiento:int, actualizado_en:iso }], total:int }`

### intake__exceptions_list
- Args: from, to. ~0,2 KB. Vacío.
- `data`: `{ items: [], total:int, next_cursor:null, fuentes: { mongo:int, legacy_data_table_solo:int } }`

### intake__intakes_checklist (FALLÓ)
- Args: ninguno (el schema no marca ningún campo como requerido).
- Respuesta: `{ ok:false, error:"intakes.checklist requiere session_id o phone (al menos uno de los dos)", trace_id, took_ms }`.
- Es un requisito condicional (uno u otro) que el `inputSchema` no expresa. No se reintentó.

### crm__contacts_summary
- Args: ninguno (declara contact_id, phone). `data = {}`.

### crm__owners_list
- Args: ninguno. ~2 KB (14 items). Lista, sin paginar.
- `data`: `{ total:int, items: [{ id, email, firstName, lastName, slack_user_id: string|null }] }`
- Contiene nombres y correos de asesores (personal). Catálogo de dimensión, no métrica.

### crm__tickets_list
- Args: from, to, limit=5. ~1,6 KB. Lista paginada.
- `data`: `{ items: [{ ticket_id, createdate:iso, hs_lastmodifieddate:iso, hs_object_id, hs_pipeline_stage, hs_ticket_priority:null, hubspot_owner_id:null, subject, owner_nombre:null }], total:int, next_cursor:string }`

### crm__deals_list
- Args: from, to, limit=5. ~2,2 KB. Lista paginada.
- `data`: `{ items: [{ deal_id, amount:string, closedate:iso, createdate:iso, deal_currency_code, dealname, dealstage, folio_ot:null, hs_lastmodifieddate:iso, hs_object_id, hubspot_owner_id, pipeline, owner_nombre }], total:int, next_cursor:string }`
- Tiempo: createdate/closedate. Dimensión: dealstage, pipeline, owner_nombre, deal_currency_code. Medida: amount.

### crm__pipeline_stats
- Args: from, to. ~0,6 KB. Agregado.
- `data`: `{ total_deals_en_pagina:int, monto_total:number, moneda_detectada:string, deals_por_moneda:{ <MONEDA>:int }, alerta_moneda_mixta:string (presente solo si hay mezcla), por_etapa:{ <etapa>:{ count:int, monto:number } }, pagina_completa:boolean, nota:null }`
- Dimensión: clave de por_etapa. Medidas: count, monto. Flag de muestra: `pagina_completa`.
- Coincide con `pipeline` en widgetViews.

### faq__faq_unanswered y faq__faq_coverage
- Ambas: `{ items: [], total:int, nota:string }`. Vacío en el rango. Forma de item no observada.

### plates__plates_catalog, plates__plates_blocked, vehicles__vehicles_purposes, delivery__emails_list, obs__metrics_conversion, jobs__jobs_list (STUBS)
- `data`: `{ mensaje:string, params_recibidos:object, motivo_bloqueo:string }` con `ok:true`. Echo de los params (en `plates_blocked`, `emails_list`, `metrics_conversion` vienen `from` y `to` como string ISO; en `jobs_list` viene `limit`).

### delivery__deliveries_list
- Args: from, to (sin límite declarado). ~24 KB (63 entregas). Lista + agregados.
- `data`: `{ rango:{desde,hasta:iso, por_defecto:boolean}, total:int, sesiones:int, por_accion:{ CONTINUAR:int, HANDOFF:int, PROPUESTA:int }, por_desenlace:{ SIN_DATO:int, DERIVADO_ASESOR:int, SESION_CERRADA_CORTESIA:int, PROPUESTA_CERRADA:int, FAQ_RESUELTA:int }, entregas:[{ timestamp:iso, session_id, telefono, accion:string, desenlace:string|null, respuesta:string }], truncado:boolean, nota:string }`
- Tiempo: timestamp. Dimensión: accion, desenlace. Medida: conteos. `respuesta` es texto del bot al cliente.
- Flag: `truncado`. Coincide con `deliveries`.

### delivery__quotes_time_to_quote
- Args: from, to. ~0,4 KB. Agregado.
- `data`: `{ sesiones_analizadas:int, sesiones_completo_sin_cotizar:int, tiempo_a_cotizacion_promedio_ms:null, tiempo_a_cotizacion_promedio_horas:null, nota:string }`
- Los promedios llegan `null` en la muestra (sin cotizaciones medibles); el schema debe permitir `null`.

### obs__metrics_funnel
- Args: from, to. ~0,5 KB. Agregado.
- `data`: `{ sesiones_totales:int, leads_identificados:int, leads_registrados_hubspot:int, cotizaciones_enviadas:int, tasa_lead_a_registro_pct:number, tasa_registro_a_cotizacion_pct:number, nota:string }`
- Coincide con `funnel`.

### obs__metrics_latency
- Args: from, to. ~1,6 KB. Agregado por workflow y por ruta.
- `data`: `{ rango, respuesta_por_mensaje:[{ workflow, workflow_id, respuesta_por_mensaje:{ cantidad:int, promedio_s, p50_s, p90_s, max_s (number) }, descartadas_por_rafaga:int, muestra:{ ejecuciones_leidas:int, mas_antigua:iso, parcial:boolean } }], clasificacion_a_respuesta_por_ruta:{ <ruta>:{ cantidad:int, promedio_s, p50_s, p90_s, max_s } }, eventos_leidos:int, nota:string }`
- Rutas observadas: SERVICIO, FAQ, CIERRE. Dimensión: workflow, ruta. Medidas: p50/p90/promedio/max (s), cantidad. Coincide con `latency`.

### obs__metrics_handoff_rate
- Args: from, to. ~1,3 KB. Agregado con serie diaria.
- `data`: `{ rango, sesiones:int, derivadas_a_humano:int, tasa_derivacion_pct:number, con_propuesta:int, por_intencion_inicial:{ <intencion>:{ sesiones, derivadas:int, tasa_pct:number } }, por_dia:{ "YYYY-MM-DD":{ sesiones, derivadas:int, tasa_pct } }, motivos_de_derivacion:{ <motivo>:int }, nota:string }`
- Serie temporal: `por_dia` (mapa por fecha, no ordenado: las claves llegan desordenadas). Intenciones observadas: SERVICIO, FAQ, SIN_CLASIFICAR, CIERRE. Motivo observado: DECISION_DEL_BOT.
- Campo extra no usado por la vista: `con_propuesta`.

### obs__errors_list
- Args: from, to. ~17 KB (82 errores). Lista + agregado.
- `data`: `{ rango, total:int, por_workflow:{ <nombre workflow>:int }, errores:[{ execution_id, workflow, workflow_id, inicio:iso, fin:iso, modo:string, nodo_con_error:string, mensaje:string }], muestra:{ ejecuciones_con_error_leidas:int, parcial:boolean }, nota:string }`
- Tiempo: inicio. Dimensión: workflow, nodo_con_error, modo. Medida: conteo. Las claves de `por_workflow` son nombres de workflow (con caracteres especiales, "|" y "·").

### obs__ai_runs
- Args: from, to. ~6,4 KB (3 agentes). Agregado por agente.
- `data`: `{ rango, por_agente:[{ agente, workflow_id, corridas:int, exitosas:int, fallidas:int, duracion:{ cantidad:int, promedio_s, p50_s, p90_s, max_s }, usaron_modelo_de_respaldo:int, tasa_respaldo_pct:number, errores_modelo_principal:{ <mensaje de error>:int }, ultimas:[{ execution_id, inicio:iso, estado:string, duracion_ms:int, uso_respaldo:boolean, error_modelo_principal:null }], muestra:{ corridas_leidas:int, parcial:boolean } }], nota:string }`
- Dimensión: agente, estado. Medida: corridas/fallidas/respaldo/duración. `errores_modelo_principal` tiene como clave el texto del error (mapa abierto).
- Coincide con `aiRuns` salvo que `ultimas` y `exitosas` no se muestran.

### jira__projects_list
- Args: limit=5. `data`: `{ items: [], total:int }`. Vacío.

### confluence__spaces_list
- Args: limit=5. `data`: `{ items: [], total:int, error:string }` con `ok:true` (error embebido).

## Saltadas (42): requieren dato, no sondeadas

- Requieren `session_id`: sessions_get, sessions_timeline, sessions_history, sessions_state, handoffs_get, intakes_get, images_get_analysis.
- Requieren `session_id`+`message`: intents_classify (además posible escritura/LLM).
- Requieren `folio_ot`: workorders_get, workorders_status_timeline. Requieren `folio`: quotes_get, quotes_pdf.
- Requieren `area` (y `query`): catalog_services, catalog_services_search, routing_advisor.
- Requieren datos de contacto: contacts_by_phone, contacts_by_email, phone_normalize, contacts_conversations, owners_slack (owner_id), contacts_notes_list, contacts_tasks_list, contacts_calls_list, contacts_emails_list.
- Requieren id de objeto: tickets_get, deals_get, plates_variants (product_id).
- Requieren `query`/`items`/params de cálculo: faq_search, plates_calculate, vehicles_calculate (purpose, marca, modelo), vehicles_normalize.
- Requieren `workflow_id`: flow_health, flow_failures, flow_failure_hotspots. Requieren `job_id`: jobs_get.
- Requieren Jira/Confluence: issues_search (jql), issue_get, issue_comments_list (issue_key), project_statuses (project_key), pages_search (query), page_get (page_id), page_children_list (page_id).
- Asíncrona, no llamada: vehicles__vehicles_market_range.

Nota: `obs__flow_health` y similares podrían sondearse con un `workflow_id` real tomado de `obs__metrics_latency` (devuelve `workflow_id`), pero eso es inferir un dato; queda como decisión del usuario.

## Diferencias contra `web/src/lib/widgetViews.ts`

1. **Sin diferencias de forma** en las 10 vistas dedicadas (intents, pipeline, funnel, sessions-active, handoff-response, latency, handoff-rate, errors, ai-runs, deliveries): todas las claves que leen existen con el tipo esperado.
2. **`intents` (intents_distribution)**: hay filas con `intencion:null`. La vista las agrupa como "Sin clasificar" vía `enumLabel`; correcto. No lee `periodo` ni `group_by`.
3. **`sessions-active`**: además del SLA_OK/SLA_WARNING hay `SLA_BREACHED` en `sessions_list`. `ENUMS` no lo traduce: sale "Sla breached" por el fallback. Conviene agregarlo ("Vencido").
4. **`pipeline`**: `por_etapa` mezcla ids numéricos y nombres; ya cubierto por `stageLabel`. `alerta_moneda_mixta` solo aparece si hay mezcla (se lee con `notesFrom`, bien).
5. **`handoff-rate`**: `por_dia` viene desordenado; la vista ordena por `localeCompare` sobre la clave ISO, correcto. `con_propuesta` no se muestra (oportunidad).
6. **`ai-runs`**: no muestra `exitosas` ni `ultimas`. `tasa_respaldo_pct` mezcla int y float (ok con `num`).
7. **Stubs**: 6 tools devuelven `{mensaje, params_recibidos, motivo_bloqueo}`; `isTodoStub` depende de que `mensaje` empiece con "TODO", cosa que no pude confirmar (solo registré forma). Si algún stub no empieza con "TODO", caería al `generic` y mostraría `mensaje`/`motivo_bloqueo` como stats.
8. **`{}` con ok:true** (sentiment_trend, followups_list, followups_no_quote_sent, contacts_summary): `isEmpty` lo cubre (`Object.keys(d).length === 0`).
9. **Error dentro de data con ok:true** (`confluence__spaces_list`): `toView` revisa `data.error` string antes que `isEmpty`, así que muestra "failed". Correcto.
10. **Tools sin vista propia que sí tienen datos útiles** y van por `generic`: followups_missing_folio, deals_list, tickets_list, intakes_*, quotes_time_to_quote, handoffs_error_rate, owners_list, etc. `generic` con objetos anidados (`expediente`, `faltantes`) puede dar tablas con celdas raras; `detectShape` ya existe, pero conviene vistas dedicadas o campos excluidos (en especial `expediente`, datos personales).
11. **`intakes_checklist`** devolvió `ok:false` porque requiere `session_id` o `phone` y el schema no lo declara; para un widget builder hay que tratarlo como "requiere dato" aunque `required` esté vacío. Lo mismo puede pasar con `contacts_summary` (contact_id o phone).

## Riesgos para fijar `outputSchema`

- Los mapas dinámicos obligan a `additionalProperties`; no enumerar claves.
- `null` frecuente: declarar `["string","null"]` o `["number","null"]` donde se observó null; la muestra es chica y otros campos pueden ser nulos.
- Mismos campos con int y float: usar `number`.
- Forma de `items` desconocida en tools vacías en este rango (misroutes, handoffs_stats, exceptions_list, faq_*, jira, confluence, followups_*, sentiment_trend): no hay base real para fijar su schema; usar los datos del catálogo o resondear con otro rango.
- Datos personales presentes en las respuestas: `telefono`, `expediente`, `owner_nombre`/emails, `respuesta`, `cuerpo`.
- La muestra es de 7 días, `limit=5`: arrays con más variación (por ejemplo `faltantes`, `ruta_cierre`) pueden tener valores no vistos.
