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

function setup(opts: { failList?: { v: boolean } } = {}) {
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
      return { ok: true, data: { name } };
    },
  };
  const clock = { t: 0 };
  const approvals = new ApprovalStore<{ chat: true }>({ ttlMs: 10_000, now: () => clock.t });
  const service = new ToolService<{ chat: true }>({ gateway, approvals, now: () => clock.t, catalogTtlMs: 1000 });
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
