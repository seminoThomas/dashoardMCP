# Dashboard del Anepsa MCP — Diseño

Fecha: 2026-09-30 · Estado: pendiente de revisión del usuario

## 1. Objetivo y alcance

Un dashboard web que hace visibles las tools del Anepsa MCP (hoy 95 ops en 13 dominios; el
usuario mencionó 96, el conteo real se muestra en el header a partir de `tools/list`) con:

- **Catálogo**: explorar y probar cada tool (playground).
- **Datos**: widgets con datos en vivo de n8n real (producción).
- **Chat con IA**: asistente vía HelmCode (API compatible con OpenAI) que usa las tools del MCP.

Decisiones ya tomadas por el usuario:

| Decisión | Elección |
|---|---|
| Alcance | Catálogo + datos + chat (las tres vistas) |
| Fuente de datos | n8n real, sin mock en ejecución |
| Arquitectura | El dashboard **consume el MCP** como cliente por HTTP (no importa `opsCatalog`/`callN8n`) |
| Escrituras | La IA y el playground requieren **autorización explícita del usuario** antes de ejecutar una tool de escritura |

Fuera de alcance (YAGNI): persistencia del historial de chat, multiusuario/roles, edición del catálogo.

## 2. Arquitectura

```
Navegador (SPA) ──► dashboard/server ──► MCP (HTTP, /mcp) ──► n8n real
                        │
                        └──► HelmCode (https://api.helmcode.com/v1)
```

- **MCP existente**: un único cambio. `registerTools` agrega `annotations: { readOnlyHint }` a
  cada tool, tomado de un flag `readOnly` en `opsCatalog`. **Sin flag = escritura.**
- **`dashboard/server`** (Node/TS, Hono con `@hono/node-server`): guarda `MCP_HTTP_KEY` y
  `HELMCODE_API_KEY`; es cliente MCP (SDK oficial, Streamable HTTP, una conexión por request
  porque el MCP es stateless); cachea `tools/list`. Endpoints:
  - `GET /api/tools` — catálogo con metadata (dominio, descripción, inputSchema, readOnly, async).
  - `POST /api/tools/:name/call` — ejecuta lecturas; para escrituras devuelve un pedido pendiente.
  - `POST /api/approvals/:id` — aprobar o rechazar un pedido pendiente.
  - `POST /api/chat` — chat con streaming (SSE) y bucle de tool calling.
  - `GET /api/models` — modelos disponibles en HelmCode.
- **`dashboard/web`** (Vite + React + TypeScript): SPA con tres vistas. Gráficos con `recharts`.
- El navegador nunca ve `MCP_HTTP_KEY` ni `HELMCODE_API_KEY`.

## 3. Autorización de escrituras (en el servidor)

- **Clasificación**: allowlist de lectura. Una op solo es lectura si el catálogo la marca
  `readOnly`. Escrituras conocidas de partida: `crm__contacts_note_create`,
  `crm__contacts_task_create`, `crm__tickets_create`, `handoff__handoffs_create`,
  `delivery__followups_nudge`, `delivery__quotes_resend`, `delivery__sessions_pause_bot`,
  `delivery__sessions_resume_bot`, `delivery__sessions_send_message`,
  `faq__faq_documents_upsert`, `plates__plates_quote_create`, `vehicles__vehicles_quote_create`
  y `plates__images_analyze` (dispara un job; se trata como escritura hasta revisarla).
  La clasificación final se revisa op por op al implementar.
- **Playground**: un call a una tool de escritura no se ejecuta; devuelve un pedido pendiente
  (`id`, op, parámetros). El usuario aprueba en pantalla y recién ahí se ejecuta.
- **Chat**: cuando el modelo pide una escritura, el bucle se pausa y la UI muestra una tarjeta
  con la op y los parámetros. Aprobar ejecuta y continúa; rechazar devuelve al modelo
  "denegado por el usuario".
- **Token de aprobación**: de un solo uso, atado al hash exacto de los parámetros y con TTL
  corto. La IA no puede aprobarse sola ni alterar los parámetros después de la aprobación.

## 4. Vistas

**Catálogo**: grilla por dominio con búsqueda y filtros (dominio, lectura/escritura, async).
Tarjeta por tool; panel de detalle con descripción, schema y formulario generado desde el
`inputSchema`. Visor de resultado con JSON colapsable, `took_ms` y `trace_id`. Para las 5 ops
async muestra `job_id` y hace polling a `jobs__jobs_get` hasta `done`/`error`, con tope de tiempo.

**Datos**: widgets solo con lecturas, cada uno con carga, error y reintento independientes, y
rango de fechas global (últimos 7 días por defecto):
- Conversión y embudo: `obs__metrics_funnel`, `obs__metrics_conversion`.
- Salud operativa: `obs__flow_health`, `obs__errors_list`, `obs__metrics_latency`.
- Handoffs: `handoff__handoffs_stats`, `handoff__handoffs_response_time`,
  `handoff__handoffs_sentiment_trend`.
- Conversaciones: `conversations__sessions_active`, `conversations__intents_distribution`.
- Ventas: `crm__pipeline_stats`.

Cada widget tiene un render genérico de respaldo (tabla/JSON) porque los `params` del catálogo
son de primera pasada y no se conocen las formas reales de respuesta de n8n.

**Chat**: selector de modelo (desde `/models`), streaming, tool calls como tarjetas colapsables
y tarjetas de aprobación. Historial solo en memoria de sesión. Modelo por defecto `qwen3.6`
(tool calling documentado en el tutorial); se verifica el tool calling de cada modelo
del selector durante la implementación.

## 5. Errores

- **MCP caído o sin auth**: banner global con el motivo; el catálogo se sirve del último
  `tools/list` cacheado, marcado como desactualizado.
- **n8n `ok:false`**: se muestran `error` y `trace_id`.
- **HelmCode con error/timeout**: mensaje en el chat con reintento; ninguna tool queda a medias.
- **Job async sin terminar**: el polling se corta por tiempo y muestra "sigue en running".

## 6. Seguridad

- El servidor escucha en `127.0.0.1` y exige `DASHBOARD_TOKEN`. Para compartirlo con el equipo,
  va detrás de nginx con TLS (como el MCP).
- Límites del chat: 8 iteraciones de tool calling por turno, tope de `max_tokens` y timeouts.
- Prompt injection: los resultados de tools contienen texto de clientes reales. El system prompt
  los declara datos, no instrucciones; la compuerta de aprobación protege las escrituras aunque
  eso falle.
- Secretos: nunca se loguean; `.env` en `.gitignore`; la key de HelmCode solo vive en el servidor.
  Recomendación: rotar la key que está hardcodeada en `Tutorial OPEN CODE/test-all-models.sh`.
- Variables nuevas en `.env` del MCP/dashboard: `HELMCODE_API_KEY`, `DASHBOARD_TOKEN`,
  `MCP_URL` y `MCP_HTTP_KEY` (la del server HTTP ya existente).

## 7. Testing (TDD estricto, `node:test` + `tsx`)

Unitarios, test primero:
- Store de aprobaciones: un solo uso, atado al hash de parámetros, TTL.
- Clasificador lectura/escritura: lo desconocido cuenta como escritura.
- Generador de formularios desde `inputSchema`.
- Bucle del chat con HelmCode y MCP falsos: pausa en escritura, rechazo, tope de iteraciones.

Integración: el MCP real (`httpServer`) contra el `mock/` existente, sin tocar producción.
El mock es solo para tests. Smoke manual: recorrer las tres vistas en el navegador.

## 8. Primer paso de implementación

Sondear respuestas reales de n8n con llamadas **solo de lectura** para ajustar los widgets.
Esto toca producción, así que requiere OK explícito del usuario en ese momento.
