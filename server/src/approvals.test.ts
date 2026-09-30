import { test } from "node:test";
import assert from "node:assert/strict";
import { ApprovalStore, hashArgs, toPublic } from "./approvals.js";

function store(ttlMs = 1000) {
  const clock = { t: 1_000_000 };
  const s = new ApprovalStore<{ chat: boolean }>({ ttlMs, now: () => clock.t });
  return { s, clock };
}

test("hashArgs no depende del orden de las claves (incluso anidadas)", () => {
  assert.equal(hashArgs({ a: 1, b: { x: 1, y: 2 } }), hashArgs({ b: { y: 2, x: 1 }, a: 1 }));
  assert.notEqual(hashArgs({ a: 1 }), hashArgs({ a: 2 }));
});

test("create devuelve id, hash y vencimiento; toPublic oculta el contexto", () => {
  const { s, clock } = store(1000);
  const a = s.create({ tool: "crm__tickets_create", args: { subject: "hola" }, context: { chat: true } });
  assert.equal(a.argsHash, hashArgs({ subject: "hola" }));
  assert.equal(a.expiresAt, clock.t + 1000);
  assert.ok(!("context" in toPublic(a)));
});

test("claim con el hash correcto funciona UNA sola vez", () => {
  const { s } = store();
  const a = s.create({ tool: "t", args: { x: 1 } });
  const first = s.claim(a.id, a.argsHash);
  assert.equal(first.ok, true);
  const second = s.claim(a.id, a.argsHash);
  assert.deepEqual(second, { ok: false, reason: "not_found" });
});

test("claim vencido se rechaza y se consume", () => {
  const { s, clock } = store(1000);
  const a = s.create({ tool: "t", args: {} });
  clock.t += 1000;
  assert.deepEqual(s.claim(a.id, a.argsHash), { ok: false, reason: "expired" });
  assert.deepEqual(s.claim(a.id, a.argsHash), { ok: false, reason: "not_found" });
});

test("claim con hash distinto se rechaza y consume la aprobación", () => {
  const { s } = store();
  const a = s.create({ tool: "t", args: { x: 1 } });
  assert.deepEqual(s.claim(a.id, hashArgs({ x: 2 })), { ok: false, reason: "hash_mismatch" });
  assert.deepEqual(s.claim(a.id, a.argsHash), { ok: false, reason: "not_found" });
});

test("los args se clonan: mutar el original no cambia lo aprobado", () => {
  const { s } = store();
  const args = { x: 1 };
  const a = s.create({ tool: "t", args });
  args.x = 999;
  const claim = s.claim(a.id, a.argsHash);
  assert.ok(claim.ok);
  assert.deepEqual(claim.ok && claim.approval.args, { x: 1 });
});

test("peek no consume y deny sí", () => {
  const { s } = store();
  const a = s.create({ tool: "t", args: {} });
  assert.equal(s.peek(a.id)?.id, a.id);
  assert.equal(s.peek(a.id)?.id, a.id);
  assert.equal(s.deny(a.id)?.id, a.id);
  assert.equal(s.peek(a.id), undefined);
  assert.equal(s.deny(a.id), null);
});

test("un id inexistente es not_found", () => {
  const { s } = store();
  assert.deepEqual(s.claim("nope", "h"), { ok: false, reason: "not_found" });
});

test("si los args devueltos se mutan después de create, claim rechaza", () => {
  const { s } = store();
  const a = s.create({ tool: "t", args: { x: 1 } });
  a.args.x = 999;
  assert.deepEqual(s.claim(a.id, a.argsHash), { ok: false, reason: "hash_mismatch" });
  assert.deepEqual(s.claim(a.id, a.argsHash), { ok: false, reason: "not_found" });
});
