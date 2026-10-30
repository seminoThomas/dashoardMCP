# Formas reales, segunda pasada (producción)

Sondeo del 2026-10-30 contra el MCP de producción, solo lectura, solo forma (claves y tipos, nunca valores). Complementa `live-shapes.md`.

- Args comunes: `from` = hace 90 días, `to` = ahora (solo si el schema los declara), `limit` = 5 donde existe. Una llamada por tool, 1,5 s de pausa.
- Envelope: `{ ok, data, trace_id, took_ms }` en las 9.
- Sondeadas: 9. Todas `ok:true`. Con items reales: 3. Vacías: 5. Sin datos de `items` pero con forma de objeto conocida: 1 (jira, vacía).

## Detalle por tool

### handoff__handoffs_stats (OBSERVADA)
- Args: from, to (declara además `group_by`, no usado).
- `data`: `{ group_by:string, items:[{ motivo:string, count:int }], total_eventos:int, excluidos_sin_campo:int }`
- Agregado por categoría (no serie). Sin flags de muestra. Sin stub.
- La clave de agrupación del item (`motivo`) probablemente sigue a `group_by`; solo se observó el default. El contrato deja el item permisivo.
- Roles: dimensión `motivo`; medidas `count`, `total_eventos`, `excluidos_sin_campo` (count).

### handoff__handoffs_sentiment_trend (OBSERVADA)
- Args: from, to (declara además `interval`, no usado).
- `data`: `{ interval:string, items:[{ periodo:string, sentimiento:string, count:int }], total_eventos:int, excluidos_sin_campo:int }`
- Serie temporal con apertura por sentimiento. `periodo` es string que NO tiene forma de ISO con hora (formato y zona sin confirmar; probablemente fecha por intervalo). Sin flags de muestra.
- Roles: tiempo `periodo` (sin grano ni tz confirmados); dimensión `sentimiento`; medida `count`.

### followup__followups_list (OBSERVADA)
- Args: from, to.
- `data`: `{ items:[{ session_id:string, telefono:string, timestamp:iso, payload:{ etapa:string, etapa_detalle:string, identificador_extraido:string } }], total:int }` (5 items).
- Lista (filas), no paginada. Sin flags de muestra ni stub.
- Roles: tiempo `timestamp`; dimensión `payload.etapa`, `payload.etapa_detalle`; pii `session_id`, `telefono`, `payload.identificador_extraido` (identificador del cliente, tratado como personal por prudencia). Medida: conteo de filas.

### conversations__intents_misroutes (vacía)
- Args: from, to. `data`: `{ items:[] , total:int, sesiones_evaluadas:int, nota:string }`. Forma de item no observable.

### followup__followups_no_quote_sent (vacía, ya no es `{}`)
- Args: from, to. `data`: `{ items:[], total:int, eventos_followup_evaluados:int, nota:string }`. Forma de item no observable.
- Nota: antes (rango 7 días) devolvía `{}`; con 90 días devuelve el objeto completo. Es decir, el `{}` anterior era un resultado vacío del filtro, no un stub.

### intake__exceptions_list (vacía)
- Args: from, to. `data`: `{ items:[], total:int, next_cursor:null, fuentes:{ mongo:int, legacy_data_table_solo:int } }`.

### faq__faq_unanswered (vacía)
- Args: from, to. `data`: `{ items:[], total:int, nota:string }`.

### faq__faq_coverage (vacía)
- Args: ninguno (no declara from/to). `data`: `{ items:[], total:int, nota:string }`.

### jira__projects_list (vacía)
- Args: limit=5. `data`: `{ items:[], total:int }`.

## Saltadas (requieren dato)
- `crm__contacts_summary` (contact_id o phone; la vez anterior `{}`), `contacts_conversations`, `contacts_notes_list`, `contacts_tasks_list`, `contacts_calls_list`, `contacts_emails_list`: requieren contacto.
- `obs__flow_health`, `flow_failures`, `flow_failure_hotspots`: requieren `workflow_id`.
- `jira__issues_search` (jql), `jira__issue_comments_list` (issue_key): requieren dato.

## Resumen
- Observadas con items reales (contrato agregado): `handoffs_stats`, `handoffs_sentiment_trend`, `followups_list`.
- Siguen sin forma observable (vacías en 90 días): `intents_misroutes`, `followups_no_quote_sent`, `exceptions_list`, `faq_unanswered`, `faq_coverage`, `jira__projects_list`. Se mantienen opacas con motivo "forma no observada"; no se inventó su forma.
- Saltadas: las de contacto, workflow_id y jira por query.
- Hallazgo: `handoffs_stats` y `sentiment_trend` devolvían items vacíos en 7 días y tienen datos en 90; en la primera pasada el rango era demasiado corto, no faltaba el dato.
