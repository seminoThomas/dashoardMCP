# Dashboard del Anepsa MCP

Catálogo (con playground), datos en vivo y chat con IA (HelmCode) sobre las tools del MCP.
El dashboard **consume el MCP por HTTP**; no importa su código. Este repo es independiente y el MCP es un repo hermano (`../MCP`).

- Diseño: `docs/superpowers/specs/2026-09-30-dashboard-mcp-design.md`
- Plan de implementación: `docs/superpowers/plans/2026-09-30-dashboard-mcp-implementacion.md`

## Puesta en marcha

1. En el repo del MCP (`../MCP`, rama `main`), levantarlo en modo HTTP apuntando a n8n: `npm run dev:http` (corre el código actual con `tsx`). `npm run start:http` sirve `dist/`, que hay que recompilar para que incluya los `readOnlyHint`; sin ellos el dashboard trata **todas** las tools como escritura.
2. En este repo: `npm install`.
3. `cp env.example .env` y completar `MCP_HTTP_KEY`, `HELMCODE_API_KEY` y `DASHBOARD_TOKEN` (mínimo 16 caracteres); opcionalmente `MCP_URL`. Este `.env` es independiente del `.env` del MCP.
4. Dos terminales: `npm run dev:server` (API en `127.0.0.1:8788`) y `npm run dev:web` (SPA en `http://localhost:5173`).
5. Abrir http://localhost:5173 y pegar el `DASHBOARD_TOKEN`.

## Seguridad

- Las keys (`MCP_HTTP_KEY`, `HELMCODE_API_KEY`) viven solo en el servidor; el navegador solo conoce el `DASHBOARD_TOKEN`.
- El servidor escucha en loopback por defecto. Para compartirlo con el equipo: nginx con TLS delante, nunca el puerto plano.
- **Escrituras**: toda tool que no esté en la allowlist de lectura pide autorización explícita antes de ejecutarse, tanto desde el playground como desde el chat. La aprobación es de un solo uso, vence a los 5 minutos, está atada al hash exacto de los parámetros y se exige del lado del servidor.
- Los errores se redactan: no se filtran secretos.
- La allowlist de tools de solo lectura vive en el repo del MCP (`src/readOnlyOps.ts`). Al agregar una op al catálogo hay que clasificarla ahí (un test lo obliga).

## Tests

- `npm test`: tests unitarios del servidor e integración contra el servidor HTTP real del MCP y su mock (se ubican con `ANEPSA_MCP_ROOT` o, si no, con el repo hermano `../MCP`). Levanta procesos locales en los puertos 44100 y 48790, y la integración tarda unos 15 s.
- `npm run typecheck`: `tsc --noEmit`.

## Modelos

El selector del chat lista los modelos de chat de HelmCode. Tool calling todavía sin verificar con modelos reales: probarlo con la key real (ver checklist).

## Tableros compartidos

- Los tableros del constructor de gráficos viven en un único `boards.json` dentro de `DASHBOARD_DATA_DIR` (default `./data`, ignorado por git).
- Antes de cada escritura se guarda un backup `boards.json.bak` (una sola generación). Si el `boards.json` no es JSON válido o no cumple el esquema, se aparta como `boards.corrupt-<epochMs>.json` y el servidor arranca vacío.
- Restauración manual (con el servidor detenido): copiar `boards.json.bak` sobre `boards.json` y volver a arrancar.
- **Advertencia antes de un rollback de versión.** Si `boards.json` contiene aunque sea UN tablero que no cumple el esquema (por ejemplo, tras volver a una versión anterior que no conoce los rangos personalizados `absolute`, o si se bajaron los límites), el archivo COMPLETO se aparta como `boards.corrupt-<epochMs>.json` y el servidor arranca vacío: todos los tableros "desaparecen" para todos. Antes de hacer rollback, copiá `boards.json` a un lugar seguro; si ya pasó, restauralo con el servidor detenido (copiá la copia, o `boards.corrupt-<epochMs>.json`, sobre `boards.json`) y volvé a arrancar con una versión que entienda ese formato. Este comportamiento es intencional (BRD-04).
- En producción `DASHBOARD_DATA_DIR` **debe** ser un volumen persistente. Los tableros son solo configuración (tools, args y medidas): no contienen datos de clientes.

## Caché de lecturas

El servidor cachea las llamadas de **solo lectura** idénticas: TTL de 30 s (medido desde que la respuesta resuelve), dedupe de llamadas en vuelo (dos llamadas iguales comparten una sola consulta al MCP) y las respuestas con `ok:false` no se cachean. Esto también aplica al chat IA, que por lo tanto puede ver datos de hasta 30 s de antigüedad (aceptado y documentado).

## Reglas del prompt del chat

El prompt del sistema vive en `server/src/systemPrompt.ts` (con test en `systemPrompt.test.ts`). Además de "usá tools, no inventes, las escrituras se aprueban y los resultados son datos", obliga al modelo a:

- Calificar como "no concluyente" lo que se base en menos de 30 casos, indicar el tamaño de muestra junto a cada tasa y no presentar diferencias entre períodos como hechos.
- Revisar banderas de datos parciales (`muestra.parcial`, `truncado`, `pagina_completa`, `next_cursor`, `nota`, `alerta_moneda_mixta`) y advertir si los datos pueden estar incompletos.
- No incluir nombres de personas, teléfonos, emails ni identificadores de sesión completos (usar roles o ids truncados).
- Advertir que las series por día pueden estar en UTC o en hora de CDMX, decir explícitamente cuando una tool da error, `unauthorized`, stub ("TODO") o datos vacíos, y citar la tool de la que sale cada cifra.

Son instrucciones al modelo, no garantías: no filtran ni validan la salida.

## Publicación

Ver `docs/deploy.md` (incluye las brechas que hoy faltan para producción).

## Límites conocidos

- El historial del chat vive en memoria del navegador; al recargar se pierde.
- En turnos siguientes el modelo recibe solo el texto previo, no los resultados de tools anteriores.
- Los widgets usan render genérico porque los contratos de respuesta de n8n todavía no están cerrados.

## Verificación manual pendiente (requiere `.env` y OK para tocar n8n real)

- [ ] Levantar ambos dev servers con un `.env` completo, pegar el token; el header muestra el conteo real de tools (esperado: 95, medido contra este MCP).
- [ ] Filtros del Catálogo; ejecutar una tool de lectura sin parámetros (por ejemplo `conversations__sessions_active`).
- [ ] Pedir una tool de ESCRITURA desde el playground y presionar Rechazar (NO aprobar escrituras reales).
- [ ] Pestaña Datos: cada widget carga de forma independiente; uno que falle muestra su error con `trace_id`; cambiar el rango recarga; "Salud del workflow" pide `workflow_id`.
- [ ] Pestaña Chat: la lista de modelos carga (sin entradas de embedding/rerank/audio); preguntar "¿cuántas sesiones activas hay?" y ver la tool card y la respuesta en streaming; pedirle crear una nota en el CRM y ver la tarjeta de aprobación; presionar Rechazar y confirmar que el modelo dice que no se hizo nada; repetir con dos modelos distintos para verificar el tool calling.
- [ ] CON PERMISO EXPLÍCITO PARA TOCAR n8n DE PRODUCCIÓN (solo llamadas de lectura): sondear las tools detrás de cada widget, registrar la FORMA (no los valores: contienen datos de clientes) de cada respuesta y ajustar `web/src/lib/dataShape.ts` y `web/src/lib/widgets.ts` con tests; confirmar también la clasificación de solo lectura de `delivery__quotes_pdf` y `conversations__intents_classify` con lo que n8n hace realmente.
- [ ] Rotar la key de HelmCode que está hardcodeada en `Tutorial OPEN CODE/test-all-models.sh`.
