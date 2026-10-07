import { test } from "node:test";
import assert from "node:assert/strict";
import { ApprovalStore } from "./approvals.js";
import type { McpGateway } from "./mcpGateway.js";
import { ToolService } from "./toolService.js";
import type { ToolInfo, ToolResult } from "./tools.js";

const tool = (name: string, readOnly: boolean): ToolInfo => ({
  name,
  domain: name.split("__")[0],
  description: name,
  inputSchema: { type: "object", properties: {} },
  readOnly,
  async: false,
});

function setup(opts: { failList?: { v: boolean }; readCacheTtlMs?: number; readCacheMax?: number; callTool?: McpGateway["callTool"] } = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  let listCount = 0;
  const gateway: McpGateway = {
    async listTools() {
      listCount += 1;
      if (opts.failList?.v) throw new Error("mcp caído");
      return [tool("obs__metrics_funnel", true), tool("crm__tickets_create", false)];
    },
    async callTool(name, args): Promise<ToolResult> {
      calls.push({ name, args });
      if (opts.callTool) return opts.callTool(name, args);
      return { ok: true, data: { name } };
    },
  };
  const clock = { t: 0 };
  const approvals = new ApprovalStore<{ chat: true }>({ ttlMs: 10_000, now: () => clock.t });
  const service = new ToolService<{ chat: true }>({ gateway, approvals, now: () => clock.t, catalogTtlMs: 1000, readCacheTtlMs: opts.readCacheTtlMs, readCacheMax: opts.readCacheMax });
  return { service, calls, clock, listCount: () => listCount };
}

test("getCatalog cachea dentro del TTL y refresca después", async () => {
  const { service, clock, listCount } = setup();
  await service.getCatalog();
  await service.getCatalog();
  assert.equal(listCount(), 1);
  clock.t += 1500;
  await service.getCatalog();
  assert.equal(listCount(), 2);
});

test("getCatalog sirve el último catálogo marcado stale si el MCP cae", async () => {
  const fail = { v: false };
  const { service, clock } = setup({ failList: fail });
  const fresh = await service.getCatalog();
  assert.equal(fresh.stale, false);
  fail.v = true;
  clock.t += 5000;
  const stale = await service.getCatalog();
  assert.equal(stale.stale, true);
  assert.equal(stale.tools.length, 2);
});

test("getCatalog lanza si el MCP cae y no hay nada cacheado", async () => {
  const { service } = setup({ failList: { v: true } });
  await assert.rejects(() => service.getCatalog(), /mcp caído/);
});

test("call: una lectura se ejecuta directo", async () => {
  const { service, calls } = setup();
  const r = await service.call("obs__metrics_funnel", { from: "a" });
  assert.equal(r.status, "ok");
  assert.deepEqual(calls, [{ name: "obs__metrics_funnel", args: { from: "a" } }]);
});

test("call: una escritura NO se ejecuta y devuelve un pedido de aprobación", async () => {
  const { service, calls } = setup();
  const r = await service.call("crm__tickets_create", { subject: "x" });
  assert.equal(r.status, "approval_required");
  assert.equal(calls.length, 0);
  assert.ok(r.status === "approval_required" && r.approval.argsHash);
});

test("call: una tool inventada no llega al MCP", async () => {
  const { service, calls } = setup();
  const r = await service.call("algo__inventado", {});
  assert.equal(r.status, "unknown_tool");
  assert.equal(calls.length, 0);
});

test("claimAndRun ejecuta con los args guardados y es de un solo uso", async () => {
  const { service, calls } = setup();
  const pending = await service.call("crm__tickets_create", { subject: "x" });
  assert.ok(pending.status === "approval_required");
  const { id, argsHash } = pending.approval;
  const first = await service.claimAndRun(id, argsHash, "playground");
  assert.equal(first.status, "executed");
  assert.deepEqual(calls, [{ name: "crm__tickets_create", args: { subject: "x" } }]);
  const second = await service.claimAndRun(id, argsHash, "playground");
  assert.deepEqual(second, { status: "rejected", reason: "not_found" });
  assert.equal(calls.length, 1);
});

test("claimAndRun con hash incorrecto o vencida no ejecuta nada", async () => {
  const { service, calls, clock } = setup();
  const a = await service.call("crm__tickets_create", { subject: "x" });
  assert.ok(a.status === "approval_required");
  assert.deepEqual(await service.claimAndRun(a.approval.id, "otro-hash", "playground"), {
    status: "rejected",
    reason: "hash_mismatch",
  });
  const b = await service.call("crm__tickets_create", { subject: "y" });
  assert.ok(b.status === "approval_required");
  clock.t += 11_000;
  assert.deepEqual(await service.claimAndRun(b.approval.id, b.approval.argsHash, "playground"), {
    status: "rejected",
    reason: "expired",
  });
  assert.equal(calls.length, 0);
});

test("una aprobación de chat no se puede resolver desde el playground (ni al revés) y no se consume", async () => {
  const { service, calls } = setup();
  const chat = service.requestApproval("crm__tickets_create", { subject: "c" }, { chat: true });
  assert.deepEqual(await service.claimAndRun(chat.id, chat.argsHash, "playground"), {
    status: "rejected",
    reason: "wrong_scope",
  });
  assert.equal(service.deny(chat.id, "playground"), null);
  // sigue viva para su scope correcto
  assert.equal((await service.claimAndRun(chat.id, chat.argsHash, "chat")).status, "executed");

  const play = service.requestApproval("crm__tickets_create", { subject: "p" });
  assert.deepEqual(await service.claimAndRun(play.id, play.argsHash, "chat"), {
    status: "rejected",
    reason: "wrong_scope",
  });
  assert.equal(calls.length, 1);
});

test("deny descarta la aprobación sin ejecutar", async () => {
  const { service, calls } = setup();
  const a = await service.call("crm__tickets_create", { subject: "x" });
  assert.ok(a.status === "approval_required");
  assert.ok(service.deny(a.approval.id, "playground"));
  assert.equal(calls.length, 0);
  assert.equal(service.deny(a.approval.id, "playground"), null);
});

test("call: falla cerrado si el catálogo está stale, incluso para readOnly", async () => {
  const fail = { v: false };
  const { service, clock, calls } = setup({ failList: fail });
  await service.getCatalog();
  fail.v = true;
  clock.t += 1500;
  const r = await service.call("obs__metrics_funnel", {});
  assert.equal(r.status, "approval_required");
  assert.equal(calls.length, 0);
});

test("claimAndRun rechaza si la tool no está en el catálogo sin consumir la aprobación", async () => {
  const { service, calls } = setup();
  const a = service.requestApproval("algo__inventado", {});
  const result = await service.claimAndRun(a.id, a.argsHash, "playground");
  assert.deepEqual(result, { status: "rejected", reason: "unknown_tool" });
  assert.equal(calls.length, 0);
});

test("caché: segunda llamada idéntica dentro del TTL no vuelve al gateway", async () => {
  const { service, calls, clock } = setup();
  const r1 = await service.call("obs__metrics_funnel", { from: "A", to: "B" });
  clock.t += 5000;
  const r2 = await service.call("obs__metrics_funnel", { from: "A", to: "B" });
  assert.equal(calls.length, 1);
  assert.deepEqual(r1, r2);
});

test("caché: expira el TTL a los 31 s", async () => {
  const { service, calls, clock } = setup();
  await service.call("obs__metrics_funnel", { from: "A", to: "B" });
  clock.t += 31_000;
  await service.call("obs__metrics_funnel", { from: "A", to: "B" });
  assert.equal(calls.length, 2);
});

test("caché: args distintos no comparten", async () => {
  const { service, calls } = setup();
  await service.call("obs__metrics_funnel", { from: "A" });
  await service.call("obs__metrics_funnel", { from: "B" });
  assert.equal(calls.length, 2);
});

test("caché: el orden de claves no importa", async () => {
  const { service, calls } = setup();
  await service.call("obs__metrics_funnel", { b: 1, a: 2 });
  await service.call("obs__metrics_funnel", { a: 2, b: 1 });
  assert.equal(calls.length, 1);
});

test("caché: las escrituras no se ejecutan ni se cachean", async () => {
  const { service, calls } = setup();
  const a = await service.call("crm__tickets_create", { subject: "x" });
  const b = await service.call("crm__tickets_create", { subject: "x" });
  assert.equal(a.status, "approval_required");
  assert.equal(b.status, "approval_required");
  assert.equal(calls.length, 0);
});

test("claimAndRun nunca usa la caché", async () => {
  const { service, calls } = setup();
  const p1 = service.requestApproval("obs__metrics_funnel", { from: "A" });
  await service.claimAndRun(p1.id, p1.argsHash, "playground");
  const p2 = service.requestApproval("obs__metrics_funnel", { from: "A" });
  await service.claimAndRun(p2.id, p2.argsHash, "playground");
  assert.equal(calls.length, 2);
});

test("dedupe en vuelo: dos simultáneas comparten una llamada", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const { service, calls } = setup({ callTool: async () => { await gate; return { ok: true, data: {} }; } });
  const p1 = service.call("obs__metrics_funnel", { from: "A" });
  const p2 = service.call("obs__metrics_funnel", { from: "A" });
  release();
  await Promise.all([p1, p2]);
  assert.equal(calls.length, 1);
});

test("ok:false no se cachea", async () => {
  let n = 0;
  const { service, calls } = setup({ callTool: async () => (++n === 1 ? { ok: false, error: "x" } : { ok: true, data: {} }) });
  await service.call("obs__metrics_funnel", {});
  await service.call("obs__metrics_funnel", {});
  assert.equal(calls.length, 2);
});

test("TTL 0 desactiva la caché pero conserva el dedupe en vuelo", async () => {
  const seq = setup({ readCacheTtlMs: 0 });
  await seq.service.call("obs__metrics_funnel", {});
  await seq.service.call("obs__metrics_funnel", {});
  assert.equal(seq.calls.length, 2);

  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const conc = setup({ readCacheTtlMs: 0, callTool: async () => { await gate; return { ok: true, data: {} }; } });
  const p1 = conc.service.call("obs__metrics_funnel", {});
  const p2 = conc.service.call("obs__metrics_funnel", {});
  release();
  await Promise.all([p1, p2]);
  assert.equal(conc.calls.length, 1);
});

test("readCacheMax evicta la más antigua", async () => {
  const { service, calls } = setup({ readCacheMax: 2 });
  await service.call("obs__metrics_funnel", { k: 1 });
  await service.call("obs__metrics_funnel", { k: 2 });
  await service.call("obs__metrics_funnel", { k: 3 });
  await service.call("obs__metrics_funnel", { k: 1 });
  assert.equal(calls.length, 4);
});

test("callTool que rechaza limpia la entrada y propaga", async () => {
  let n = 0;
  const { service, calls } = setup({ callTool: async () => { if (++n === 1) throw new Error("boom"); return { ok: true, data: {} }; } });
  await assert.rejects(() => service.call("obs__metrics_funnel", {}), /boom/);
  const r = await service.call("obs__metrics_funnel", {});
  assert.equal(r.status, "ok");
  assert.equal(calls.length, 2);
});

test("invalidación: lectura repetida con los mismos args llama al gateway una sola vez", async () => {
  const { service, calls } = setup();
  await service.call("obs__metrics_funnel", { from: "A" });
  await service.call("obs__metrics_funnel", { from: "A" });
  assert.equal(calls.length, 1);
});

test("invalidación: una escritura aprobada y ejecutada vacía el caché de lecturas", async () => {
  const { service, calls } = setup();
  await service.call("obs__metrics_funnel", { from: "A" });
  const w = await service.call("crm__tickets_create", { subject: "x" });
  assert.ok(w.status === "approval_required");
  assert.equal((await service.claimAndRun(w.approval.id, w.approval.argsHash, "playground")).status, "executed");
  await service.call("obs__metrics_funnel", { from: "A" });
  assert.deepEqual(calls.map((c) => c.name), ["obs__metrics_funnel", "crm__tickets_create", "obs__metrics_funnel"]);
});

test("invalidación: una escritura ejecutada con ok:false también vacía el caché", async () => {
  const { service, calls } = setup({ callTool: async (name) => (name === "crm__tickets_create" ? { ok: false, error: "x" } : { ok: true, data: {} }) });
  await service.call("obs__metrics_funnel", {});
  const w = await service.call("crm__tickets_create", { subject: "x" });
  assert.ok(w.status === "approval_required");
  await service.claimAndRun(w.approval.id, w.approval.argsHash, "playground");
  await service.call("obs__metrics_funnel", {});
  assert.equal(calls.filter((c) => c.name === "obs__metrics_funnel").length, 2);
});

test("invalidación: una aprobación rechazada (hash_mismatch / expired) NO vacía el caché", async () => {
  const { service, calls, clock } = setup();
  await service.call("obs__metrics_funnel", { from: "A" });
  const a = await service.call("crm__tickets_create", { subject: "x" });
  assert.ok(a.status === "approval_required");
  assert.deepEqual(await service.claimAndRun(a.approval.id, "otro-hash", "playground"), { status: "rejected", reason: "hash_mismatch" });
  const b = await service.call("crm__tickets_create", { subject: "y" });
  assert.ok(b.status === "approval_required");
  clock.t += 11_000;
  assert.deepEqual(await service.claimAndRun(b.approval.id, b.approval.argsHash, "playground"), { status: "rejected", reason: "expired" });
  // el TTL de lecturas (30 s) aún no venció desde la lectura original? 11 s < 30 s: sigue cacheada
  await service.call("obs__metrics_funnel", { from: "A" });
  assert.equal(calls.length, 1);
});

test("invalidación: una lectura en vuelo al ejecutar la escritura no se comparte con la lectura posterior", async () => {
  let releaseRead!: () => void;
  const gate = new Promise<void>((r) => { releaseRead = r; });
  let reads = 0;
  const { service, calls } = setup({
    callTool: async (name) => {
      if (name === "obs__metrics_funnel") {
        reads += 1;
        if (reads === 1) { await gate; return { ok: true, data: { v: "vieja" } }; }
        return { ok: true, data: { v: "nueva" } };
      }
      return { ok: true, data: {} };
    },
  });
  const inFlight = service.call("obs__metrics_funnel", { from: "A" });
  const w = await service.call("crm__tickets_create", { subject: "x" });
  assert.ok(w.status === "approval_required");
  await service.claimAndRun(w.approval.id, w.approval.argsHash, "playground");
  const after = await service.call("obs__metrics_funnel", { from: "A" });
  assert.ok(after.status === "ok" && (after.result as { ok: true; data: { v: string } }).data.v === "nueva");
  releaseRead();
  await inFlight;
  assert.equal(calls.filter((c) => c.name === "obs__metrics_funnel").length, 2);
  // la entrada nueva sigue cacheada: la vieja, al resolver, no la pisó ni la borró
  await service.call("obs__metrics_funnel", { from: "A" });
  assert.equal(calls.filter((c) => c.name === "obs__metrics_funnel").length, 2);
});

test("entrada evictada en vuelo no borra una entrada nueva con la misma clave", async () => {
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((r) => { releaseFirst = r; });
  let calls = 0;
  const { service } = setup({ readCacheMax: 1, callTool: async () => { calls++; if (calls === 1) await firstGate; return { ok: true, data: { calls } }; } });
  const pA = service.call("obs__metrics_funnel", { k: "A" });
  await new Promise((r) => setTimeout(r, 5));
  await service.call("obs__metrics_funnel", { k: "B" });
  const pA2 = service.call("obs__metrics_funnel", { k: "A" });
  releaseFirst();
  await Promise.all([pA, pA2]);
  await service.call("obs__metrics_funnel", { k: "A" });
  assert.equal(calls, 3);
});
