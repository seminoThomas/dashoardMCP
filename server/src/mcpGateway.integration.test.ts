import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createMcpGateway } from "./mcpGateway.js";
import { contractState, extractRowSets } from "../../web/src/lib/rowSets";

// Raíz del repo del MCP: ANEPSA_MCP_ROOT o la carpeta hermana ../MCP (server/src -> ../../../MCP)
const root = process.env.ANEPSA_MCP_ROOT ?? fileURLToPath(new URL("../../../MCP/", import.meta.url));
const MOCK_PORT = "44100";
const MCP_PORT = "48790";
const N8N_KEY = "test-n8n-key";
const MCP_KEY = "test-mcp-http-key";
const children: ChildProcess[] = [];

function start(script: string, env: Record<string, string>): ChildProcess {
  const child = spawn(process.execPath, ["--import", "tsx", script], {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: "ignore",
  });
  children.push(child);
  return child;
}

async function waitFor(url: string, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 404) return;
    } catch {
      /* todavía no levantó */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No levantó a tiempo: ${url}`);
}

before(async () => {
  if (!existsSync(root)) {
    throw new Error(
      `No encontré el repo del MCP en ${root}. Definí ANEPSA_MCP_ROOT con la ruta a la raíz del repo MCP.`,
    );
  }
  start("mock/server.ts", { MOCK_PORT, MOCK_MCP_KEY: N8N_KEY });
  start("src/httpServer.ts", {
    N8N_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
    N8N_MCP_KEY: N8N_KEY,
    MCP_HTTP_KEY: MCP_KEY,
    MCP_HTTP_PORT: MCP_PORT,
    MCP_HTTP_HOST: "127.0.0.1",
  });
  await waitFor(`http://127.0.0.1:${MCP_PORT}/health`);
  await waitFor(`http://127.0.0.1:${MOCK_PORT}/`);
});

after(() => {
  for (const c of children) c.kill();
});

const gateway = () => createMcpGateway({ url: `http://127.0.0.1:${MCP_PORT}/mcp`, key: MCP_KEY });

test("listTools devuelve el catálogo con readOnly resuelto desde las annotations", async () => {
  const tools = await gateway().listTools();
  assert.ok(tools.length >= 95, `esperaba al menos 95 tools y llegaron ${tools.length}`);
  const read = tools.find((t) => t.name === "crm__contacts_by_email");
  const write = tools.find((t) => t.name === "crm__contacts_note_create");
  assert.equal(read?.readOnly, true);
  assert.equal(write?.readOnly, false);
  assert.equal(read?.domain, "crm");
  assert.ok(read?.inputSchema && "properties" in read.inputSchema);
});

test("callTool ejecuta una lectura contra el mock y parsea el envelope", async () => {
  const result = await gateway().callTool("conversations__sessions_active", {});
  assert.equal(result.ok, true);
  assert.ok(result.trace_id);
});

test("callTool con llave incorrecta no lanza: devuelve ok=false", async () => {
  const bad = createMcpGateway({ url: `http://127.0.0.1:${MCP_PORT}/mcp`, key: "incorrecta" });
  const result = await bad.callTool("conversations__sessions_active", {});
  assert.equal(result.ok, false);
  assert.ok(result.error);
});

test("listTools con llave incorrecta lanza", async () => {
  const bad = createMcpGateway({ url: `http://127.0.0.1:${MCP_PORT}/mcp`, key: "incorrecta" });
  await assert.rejects(() => bad.listTools());
});

test("integración: outputSchema con x-rows visible y callTool ok (TCT-03)", async () => {
  const tools = await gateway().listTools();
  const t = tools.find((x) => x.name === "conversations__sessions_active");
  assert.ok(t?.outputSchema, "conversations__sessions_active sin outputSchema");
  assert.ok(JSON.stringify(t!.outputSchema).includes('"x-rows"'), "outputSchema sin x-rows");
  const result = await gateway().callTool("conversations__sessions_active", {});
  assert.equal(result.ok, true);
});

type RowSetSpec = { id: string; path: string; kind: string };
const EXPECTED: Record<string, RowSetSpec[]> = {
  conversations__sessions_active: [{ id: "items", path: "data.items", kind: "array" }],
  conversations__intents_distribution: [{ id: "items", path: "data.items", kind: "array" }],
  crm__pipeline_stats: [{ id: "por_etapa", path: "data.por_etapa", kind: "map" }, { id: "por_moneda", path: "data.deals_por_moneda", kind: "map" }],
  obs__metrics_funnel: [{ id: "funnel", path: "data", kind: "record" }],
  handoff__handoffs_response_time: [{ id: "tiempos", path: "data", kind: "record" }],
  obs__metrics_latency: [{ id: "respuesta_por_mensaje", path: "data.respuesta_por_mensaje", kind: "array" }, { id: "por_ruta", path: "data.clasificacion_a_respuesta_por_ruta", kind: "map" }],
  obs__metrics_handoff_rate: [
    { id: "resumen", path: "data", kind: "record" },
    { id: "por_intencion_inicial", path: "data.por_intencion_inicial", kind: "map" },
    { id: "por_dia", path: "data.por_dia", kind: "map" },
    { id: "motivos", path: "data.motivos_de_derivacion", kind: "map" },
  ],
  obs__errors_list: [{ id: "por_workflow", path: "data.por_workflow", kind: "map" }, { id: "errores", path: "data.errores", kind: "array" }],
  obs__ai_runs: [{ id: "por_agente", path: "data.por_agente", kind: "array" }],
  delivery__deliveries_list: [
    { id: "por_accion", path: "data.por_accion", kind: "map" },
    { id: "por_desenlace", path: "data.por_desenlace", kind: "map" },
    { id: "entregas", path: "data.entregas", kind: "array" },
  ],
};

test("L3-26: los row sets del MCP real coinciden con la spec", async () => {
  const tools = await gateway().listTools();
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  for (const [name, expected] of Object.entries(EXPECTED)) {
    const t = tools.find((x) => x.name === name);
    assert.ok(t, `falta ${name}`);
    assert.deepEqual(contractState(t!), { buildable: true }, name);
    const got = extractRowSets(t!.outputSchema).map((r) => ({ id: r.id, path: r.path, kind: r.kind })).sort(byId);
    assert.deepEqual(got, [...expected].sort(byId), name);
  }
  const opaque = tools.find((x) => x.name === "plates__plates_catalog");
  assert.ok(opaque);
  assert.deepEqual(contractState(opaque!), { buildable: false, reason: "opaque", message: "Sin contrato de datos todavía" });
});
