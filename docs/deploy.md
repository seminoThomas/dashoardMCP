# Publicar el dashboard para el equipo

Guía basada en lo que el código hace hoy (`server/src/index.ts`, `app.ts`, `config.ts`, `web/vite.config.ts`, `package.json`, `.env.example`). Lo que no se pudo comprobar está marcado como **SIN VERIFICAR**. Antes de seguir, leé la sección [Brechas detectadas](#brechas-detectadas): hoy el repo **no trae** un camino de producción completo.

## Qué es lo que se publica

Dos piezas:

1. **Servidor API** (Hono, `server/src/index.ts`): expone solo rutas `/api/*` (`/api/health`, `/api/boards`, `/api/tools`, `/api/chat`, etc.). Todas, salvo `/api/health` (ver nota abajo), exigen `Authorization: Bearer <DASHBOARD_TOKEN>`.
2. **Front** (SPA React + Vite, carpeta `web/`): en desarrollo lo sirve Vite en el puerto 5173 y reenvía `/api` al servidor.

Además el dashboard **consume el MCP por HTTP** (`MCP_URL`), que vive en el repo hermano `../MCP`. El MCP tiene que estar levantado y accesible desde el servidor del dashboard (**SIN VERIFICAR** cómo se despliega el MCP en producción; no es parte de este repo).

> Nota sobre `/api/health`: está declarado en `app.ts` antes del middleware de autenticación (`app.get("/api/health", ...)` en la línea 50, middleware en la 52), por lo que responde `{ ok: true }` sin token. Sirve para chequeos de salud.

## ¿El servidor sirve el front compilado?

**No.** En `server/src` no hay `serveStatic` ni ninguna ruta que entregue `index.html` o assets (la única referencia a rutas está en `app.ts`, todas bajo `/api`). El servidor Hono solo habla `/api`. Para publicar hay que servir los estáticos del front con otro componente (nginx, en el ejemplo de abajo).

## Cómo se genera el front para producción

`package.json` define estos scripts: `dev:server`, `dev:web`, `test`, `e2e`, `typecheck`. **No existe un script `build` ni `start`.** `vite` está en `devDependencies`, y `web/vite.config.ts` no define `build.outDir`, por lo que, con la configuración actual, el comando estándar de Vite sería:

```bash
npx vite build web      # SIN VERIFICAR: no se ejecutó (en este repo no se compila en las tareas de desarrollo)
```

Por convención de Vite eso dejaría la salida en `web/dist/` (`.gitignore` ignora `dist`). La ruta exacta y que el build funcione quedan **SIN VERIFICAR**. Las llamadas del front usan rutas relativas (`fetch("/api/...")` en `web/src/lib/api.ts`), por eso el front y la API deben salir bajo el **mismo origen** (mismo dominio), con `/api` proxeado por nginx. No hay CORS configurado (ver Brechas).

## Variables de entorno

El servidor carga `.env` desde el directorio de trabajo (`import "dotenv/config"`). Ese `.env` es independiente del `.env` del MCP. Referencia: `.env.example`.

| Variable | Requerida | Default | Notas |
|---|---|---|---|
| `MCP_HTTP_KEY` | Sí | – | Llave del MCP (`MCP_HTTP_KEY` del MCP). |
| `HELMCODE_API_KEY` | Sí | – | Key de HelmCode (LLM del chat). |
| `DASHBOARD_TOKEN` | Sí | – | Token de acceso del equipo. Mínimo 16 caracteres (si es más corto el servidor no arranca). |
| `MCP_URL` | No | `http://127.0.0.1:8787/mcp` | URL del MCP en modo HTTP. |
| `HELMCODE_BASE_URL` | No | `https://api.helmcode.com/v1` | Se le quitan las `/` finales. |
| `DASHBOARD_DEFAULT_MODEL` | No | `qwen3.6` | Modelo por defecto del chat. |
| `DASHBOARD_HOST` | No | `127.0.0.1` | Interfaz de escucha. |
| `DASHBOARD_PORT` | No | `8788` | Si el valor no es un entero válido (1-65535) cae silenciosamente a 8788. |
| `DASHBOARD_DATA_DIR` | No | `./data` | Directorio de tableros, relativo al directorio de trabajo del proceso. |

Si falta alguna requerida, el proceso termina con `Faltan variables de entorno: ...`.

Los secretos (`MCP_HTTP_KEY`, `HELMCODE_API_KEY`, `DASHBOARD_TOKEN`) se redactan de los errores y nunca se loguean.

## Escucha en loopback

Por defecto el servidor escucha en `127.0.0.1:8788`: **no es alcanzable desde la red**. Es lo correcto detrás de nginx en la misma máquina. No pongas `DASHBOARD_HOST=0.0.0.0` para exponerlo: el puerto plano no tiene TLS y el token viajaría en claro. Si nginx está en otra máquina/contenedor, restringí el puerto por firewall a esa IP.

## Token de acceso

Mínimo 16 caracteres. Para generarlo (comando de `.env.example`):

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Da 48 caracteres hexadecimales. El navegador lo guarda en `sessionStorage` (por pestaña) y lo manda como `Authorization: Bearer ...`. La comparación en el servidor es en tiempo constante. Hay un solo token compartido para todo el equipo; para rotarlo, cambiá `DASHBOARD_TOKEN` y reiniciá el servicio. **SIN VERIFICAR**: no hay límite de intentos (rate limiting) en el código; si hace falta, ponelo en nginx (`limit_req`).

## Directorio de tableros (volumen persistente)

- Los tableros viven en `boards.json` dentro de `DASHBOARD_DATA_DIR`.
- Antes de cada escritura se guarda `boards.json.bak` (una sola generación).
- Si `boards.json` no es JSON válido o no cumple el esquema, se aparta como `boards.corrupt-<epochMs>.json` y el servidor arranca vacío.
- Restauración manual (servidor detenido): copiar `boards.json.bak` sobre `boards.json`.
- En producción usá una **ruta absoluta** en un volumen persistente que sobreviva a los deploys, con permisos de escritura para el usuario del servicio, y hacé backup periódico. Los tableros son configuración (tools, args, medidas), no datos de clientes.

## Caché de lecturas

El servidor cachea las llamadas **de solo lectura** idénticas: TTL de 30 s, dedupe de llamadas en vuelo y no cachea respuestas `ok:false`. El chat puede ver datos de hasta 30 s de antigüedad. Es un caché en memoria del proceso: se pierde al reiniciar y no se comparte entre instancias.

Las aprobaciones de escrituras (`ApprovalStore`) también viven en memoria del proceso (`index.ts`): corré **una sola instancia** (no un cluster de pm2 con varias instancias) o una aprobación pedida en una instancia no existirá en otra. Esto se deduce del código; el comportamiento con varias instancias está **SIN VERIFICAR**.

## Ejemplo: nginx con TLS

Supone: front compilado copiado a `/var/www/anepsa-dashboard` y servidor en `127.0.0.1:8788`. Cambiá los placeholders.

```nginx
server {
    listen 80;
    server_name dashboard.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name dashboard.example.com;

    ssl_certificate     /etc/ssl/<ruta-al>/fullchain.pem;
    ssl_certificate_key /etc/ssl/<ruta-a-la>/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    # Front estático (SPA): cualquier ruta cae en index.html
    root /var/www/anepsa-dashboard;
    index index.html;
    location / {
        try_files $uri /index.html;
    }

    # API del dashboard
    location /api/ {
        proxy_pass http://127.0.0.1:8788;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";

        # El chat responde por SSE: sin buffering y con timeouts largos
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;

        # Opcional (SIN VERIFICAR el tamaño necesario): el historial del chat va en el body
        client_max_body_size 2m;
    }
}
```

`http2 on;` requiere nginx >= 1.25.1 (en versiones anteriores va en `listen 443 ssl http2;`). Todo el ejemplo está **SIN VERIFICAR** (no se probó contra un nginx real).

## Ejemplo: servicio systemd

Como no hay script de producción (ver Brechas), el único comando de arranque del servidor que existe en el repo es el de desarrollo (`tsx watch server/src/index.ts`). Una alternativa **SIN VERIFICAR** es correr el mismo entrypoint con `tsx` sin `watch`:

```ini
# /etc/systemd/system/anepsa-dashboard.service
[Unit]
Description=Dashboard del Anepsa MCP (API)
After=network.target

[Service]
Type=simple
User=anepsa
WorkingDirectory=/opt/anepsa-dashboard
EnvironmentFile=/opt/anepsa-dashboard/.env
# El .env define DASHBOARD_HOST=127.0.0.1 y DASHBOARD_DATA_DIR=/var/lib/anepsa-dashboard
ExecStart=/usr/bin/npx tsx server/src/index.ts
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Requiere `npm install` en `/opt/anepsa-dashboard` (`tsx` está en `devDependencies`, así que hay que instalarlas también). Con pm2 sería el equivalente (`pm2 start "npx tsx server/src/index.ts" --name anepsa-dashboard`, **una** instancia). Ambos **SIN VERIFICAR**.

## Brechas detectadas

Cosas que faltan para un despliegue de producción. No se implementaron, solo se documentan:

1. **El servidor no sirve el front.** Evidencia: `server/src/app.ts` solo declara rutas `/api/*` (health, boards, tools, approvals, models, chat) y no hay `serveStatic` ni referencia a `index.html` en `server/src`. Requiere nginx (u otro) para los estáticos.
2. **No hay scripts `build` ni `start`.** Evidencia: `package.json` `scripts` solo trae `dev:server`, `dev:web`, `test`, `e2e`, `typecheck`. Tampoco hay build del servidor: el único arranque es `tsx` sobre TypeScript (`dev:server` usa `tsx watch`), y `tsx` es `devDependency`.
3. **`web/vite.config.ts` no configura `build`.** Solo `plugins`, `optimizeDeps` y `server.proxy` (el proxy aplica únicamente a `vite` en desarrollo, no a un build estático). No hay `base` ni `outDir` explícitos.
4. **Sin Dockerfile, `docker-compose`, ni configuración de pm2/systemd** en el repo (no hay archivos de ese tipo en la raíz).
5. **Sin CORS ni confianza en proxy.** `app.ts` no registra CORS: el front y la API deben compartir origen. El servidor tampoco usa `X-Forwarded-*`.
6. **Token único y sin rate limiting** (`app.ts`, middleware de `/api/*`): un solo `DASHBOARD_TOKEN` compartido y sin límite de intentos.
7. **Estado en memoria** (`index.ts`: `new ApprovalStore()`, caché de lecturas): obliga a una sola instancia y se pierde al reiniciar.
8. **Dependencia del MCP**: `MCP_URL` por defecto apunta a `127.0.0.1:8787` y el README advierte que `npm run start:http` del MCP sirve `dist/` sin `readOnlyHint` si no se recompila; en caso contrario el dashboard trata todas las tools como escritura. El despliegue del MCP es otro repo y queda **SIN VERIFICAR** aquí.
9. **Sin pruebas de despliegue ni verificación manual con credenciales reales** (ver "Verificación manual pendiente" en `README.md`).
