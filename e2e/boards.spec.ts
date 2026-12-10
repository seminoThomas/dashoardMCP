import { test, expect, type Page } from "@playwright/test";
import { errorsListSchema, funnelSchema, handoffRateSchema, opaqueSchema, sentimentTrendSchema, sessionsActiveSchema } from "../web/src/lib/pipelineFixtures";

const TOKEN = "0123456789abcdef0123";

type Tool = { name: string; domain: string; description: string; inputSchema: Record<string, unknown>; outputSchema?: Record<string, unknown>; readOnly: boolean; async: boolean };
const tool = (name: string, outputSchema: Record<string, unknown> | undefined, over: Partial<Tool> = {}): Tool => ({
  name, domain: name.split("__")[0], description: name, inputSchema: { type: "object", properties: { from: {}, to: {} } }, ...(outputSchema ? { outputSchema } : {}), readOnly: true, async: false, ...over,
});

const CATALOG: Tool[] = [
  tool("obs__metrics_handoff_rate", handoffRateSchema),
  tool("obs__errors_list", errorsListSchema),
  tool("handoff__handoffs_sentiment_trend", sentimentTrendSchema),
  tool("obs__metrics_funnel", funnelSchema),
  tool("conversations__sessions_active", sessionsActiveSchema),
  tool("plates__plates_catalog", opaqueSchema),
  tool("crm__tickets_create", undefined, { readOnly: false }),
];

const CALLS: Record<string, unknown> = {
  obs__metrics_handoff_rate: { sesiones: 120, derivadas_a_humano: 18, tasa_derivacion_pct: 15, con_propuesta: 7, por_intencion_inicial: { SERVICIO: { sesiones: 70, derivadas: 10, tasa_pct: 14.3 } }, por_dia: { "2026-10-03": { sesiones: 20, derivadas: 3, tasa_pct: 15 }, "2026-10-01": { sesiones: 18, derivadas: 2, tasa_pct: 11.1 } }, motivos_de_derivacion: { DECISION_DEL_BOT: 18 }, nota: "ok" },
  obs__errors_list: { total: 2, errores: [{ execution_id: "e1", workflow: "WF", workflow_id: "1", inicio: "2026-10-01T10:00:00", fin: "2026-10-01T10:01:00", modo: "webhook", nodo_con_error: "Nodo", mensaje: "boom" }], por_workflow: { "WF-API": 2 }, muestra: { ejecuciones_con_error_leidas: 2, parcial: true }, nota: "ok" },
  handoff__handoffs_sentiment_trend: { items: [{ periodo: "2026-10-01", sentimiento: "positivo", count: 3 }], total_eventos: 3, excluidos_sin_campo: 0 },
  conversations__sessions_active: { items: [{ _id: "x", session_id: "sesion-0001", telefono: "+520000000001", etapa: "SERVICIO", estado_fsm: "CLASIFICADO", sla: "SLA_OK", iniciado_en: "2026-10-01T00:00:00-06:00", ultimo_evento_en: "2026-10-01T00:00:00-06:00" }], total: 1, ventana_horas: 24 },
  obs__metrics_funnel: { sesiones_totales: 100, leads_identificados: 40, leads_registrados_hubspot: 20, cotizaciones_enviadas: 5, tasa_lead_a_registro_pct: 50, tasa_registro_a_cotizacion_pct: 25, nota: "ok" },
};

type Board = { id: string; name: string; version: number; createdAt: string; updatedAt: string; widgets: unknown[] };

function makeStore() {
  const boards: Board[] = [];
  let seq = 0;
  const now = () => new Date(1_790_000_000_000 + seq * 1000).toISOString();
  return {
    boards,
    list: () => boards.map((b) => ({ id: b.id, name: b.name, version: b.version, updatedAt: b.updatedAt, widgetCount: b.widgets.length })),
    create(name: string) { seq++; const b: Board = { id: `b_${String(seq).padStart(8, "0")}`, name, version: 1, createdAt: now(), updatedAt: now(), widgets: [] }; boards.push(b); return b; },
    get: (id: string) => boards.find((b) => b.id === id) ?? null,
    bump(id: string) { const b = boards.find((x) => x.id === id); if (b) { b.version++; b.updatedAt = now(); } },
    update(id: string, rest: Record<string, unknown>, baseVersion: number) {
      const b = boards.find((x) => x.id === id);
      if (!b) return { code: 404 as const };
      if (b.version !== baseVersion) return { code: 409 as const, board: b };
      seq++;
      b.name = String(rest.name); b.widgets = (rest.widgets as unknown[]) ?? []; b.version++; b.updatedAt = now();
      return { code: 200 as const, board: b };
    },
    remove(id: string) { const i = boards.findIndex((b) => b.id === id); if (i < 0) return false; boards.splice(i, 1); return true; },
  };
}

async function mockApi(page: Page, store: ReturnType<typeof makeStore>, failing = new Set<string>()) {
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/tools/*/call", (route) => {
    const name = decodeURIComponent(route.request().url().split("/api/tools/")[1].replace("/call", ""));
    if (failing.has(name)) return route.fulfill(json({ status: "ok", result: { ok: false, error: "timeout" } }));
    return route.fulfill(json({ status: "ok", result: { ok: true, data: CALLS[name] ?? {}, trace_id: "t" } }));
  });
  await page.route("**/api/tools", (r) => r.fulfill(json({ tools: CATALOG, stale: false, fetchedAt: Date.now() })));
  await page.route("**/api/boards**", async (route) => {
    const req = route.request();
    const id = new URL(req.url()).pathname.split("/").filter(Boolean)[2];
    const method = req.method();
    if (!id && method === "GET") return route.fulfill(json({ boards: store.list() }));
    if (!id && method === "POST") return route.fulfill(json({ board: store.create(JSON.parse(req.postData() ?? "{}").name) }, 201));
    if (id && method === "GET") { const b = store.get(id); return b ? route.fulfill(json({ board: b })) : route.fulfill(json({ error: "board_not_found" }, 404)); }
    if (id && method === "PUT") {
      const { baseVersion, ...rest } = JSON.parse(req.postData() ?? "{}");
      const res = store.update(id, rest, baseVersion);
      if (res.code === 404) return route.fulfill(json({ error: "board_not_found" }, 404));
      if (res.code === 409) return route.fulfill(json({ error: "version_conflict", board: res.board }, 409));
      return route.fulfill(json({ board: res.board }));
    }
    if (id && method === "DELETE") return store.remove(id) ? route.fulfill(json({ deleted: true })) : route.fulfill(json({ error: "board_not_found" }, 404));
    return route.fulfill(json({ error: "nope" }, 500));
  });
}

async function boot(page: Page, store: ReturnType<typeof makeStore>, failing = new Set<string>()) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push(m.text()); });
  await page.addInitScript((t) => sessionStorage.setItem("anepsa-dashboard-token", t), TOKEN);
  await mockApi(page, store, failing);
  return errors;
}

async function openBoards(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Datos" })).toBeVisible();
  await page.getByRole("tab", { name: "Datos" }).click();
  await page.getByRole("tab", { name: "Mis tableros" }).click();
}

async function createBoard(page: Page, name = "Operación") {
  await page.getByPlaceholder("Nombre del tablero").fill(name);
  await page.getByRole("button", { name: "Nuevo tablero" }).click();
  await expect(page.getByRole("button", { name: "Agregar widget" })).toBeVisible();
}

async function addSourceWithTool(page: Page, index: number, toolName: string) {
  await page.locator(".source-card").nth(index).getByRole("combobox").first().selectOption(toolName);
}

test("(a)(b)(g) crear tablero, cruzar 3 fuentes por día y ver el gráfico", async ({ page }) => {
  const store = makeStore();
  const errors = await boot(page, store);
  await openBoards(page);
  await createBoard(page);
  await page.getByRole("button", { name: "Agregar widget" }).click();
  await page.getByLabel("Título").fill("Derivación vs. errores por día");

  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Agregar fuente" }).click();
  await addSourceWithTool(page, 0, "obs__metrics_handoff_rate");
  await addSourceWithTool(page, 1, "obs__errors_list");
  await addSourceWithTool(page, 2, "handoff__handoffs_sentiment_trend");

  await page.getByRole("button", { name: "Guardar widget" }).click();
  await expect(page.locator(".widget svg").first()).toBeVisible({ timeout: 15_000 });
  expect(errors, errors.join("\n")).toEqual([]);
});

test("(e) STUB y opacas no son seleccionables", async ({ page }) => {
  const store = makeStore();
  await boot(page, store);
  await openBoards(page);
  await createBoard(page);
  await page.getByRole("button", { name: "Agregar widget" }).click();
  await page.getByRole("button", { name: "Agregar fuente" }).click();
  const card = page.locator(".source-card").first();
  const options = await card.locator("optgroup option").allTextContents();
  expect(options).not.toContain("plates__plates_catalog");
  expect(options).not.toContain("crm__tickets_create");
  await card.getByText(/No disponibles/).click();
  await expect(card.getByText(/Sin contrato de datos todavía/)).toBeVisible();
  await expect(card.getByText(/No es de solo lectura/)).toBeVisible();
});

test("(c) persistencia tras recargar", async ({ page }) => {
  const store = makeStore();
  await boot(page, store);
  await openBoards(page);
  await createBoard(page, "Persistente");
  await page.reload();
  await page.getByRole("tab", { name: "Datos" }).click();
  await page.getByRole("tab", { name: "Mis tableros" }).click();
  await expect(page.getByRole("option", { name: "Persistente" })).toBeAttached();
});

test("(d) conflicto 409 muestra el banner con dos botones", async ({ page }) => {
  const store = makeStore();
  await boot(page, store);
  await openBoards(page);
  await createBoard(page);
  const id = store.boards[0].id;
  store.bump(id); // otra pestaña guardó
  page.on("dialog", (d) => d.accept("Nuevo"));
  await page.getByRole("button", { name: "Renombrar" }).click();
  await expect(page.getByText(/Alguien más modificó este tablero/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Usar la versión del servidor" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sobrescribir con mi versión" })).toBeVisible();
});

test("(f)(l) una fuente que falla no rompe el resto y deja aviso", async ({ page }) => {
  const store = makeStore();
  await boot(page, store, new Set(["obs__errors_list"]));
  await openBoards(page);
  await createBoard(page);
  await page.getByRole("button", { name: "Agregar widget" }).click();
  await page.getByRole("button", { name: "Agregar fuente" }).click();
  await addSourceWithTool(page, 0, "obs__metrics_handoff_rate");
  await page.getByRole("button", { name: "Agregar fuente" }).click();
  await addSourceWithTool(page, 1, "obs__errors_list");
  await page.getByRole("button", { name: "Guardar widget" }).click();
  await expect(page.locator(".widget").first()).toContainText(/falló/i, { timeout: 15_000 });
});

test("(h) los 14 widgets fijos siguen renderizando", async ({ page }) => {
  const store = makeStore();
  await boot(page, store);
  await openBoards(page);
  await expect(page.getByRole("tab", { name: "Widgets fijos" })).toBeVisible();
  await page.getByRole("tab", { name: "Widgets fijos" }).click();
  await expect(page.locator(".widget")).toHaveCount(14, { timeout: 15_000 });
});

test("(j) modo oscuro aplica la paleta oscura", async ({ page }) => {
  const store = makeStore();
  await boot(page, store);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const color = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--series-1").trim());
  expect(color).toBe("#6ea0ff");
});
