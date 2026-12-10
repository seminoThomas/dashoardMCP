import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyResult, detectPartial, detectPartialByName } from "./partial";
import type { PartialFlag } from "./rowSets";

const flag = (path: string, when: true | false | "non-null" = true): PartialFlag => ({ path, when });

test("detectPartial: flag simple y polaridad invertida", () => {
  assert.equal(detectPartial({ muestra: { parcial: true } }, [flag("muestra.parcial")]), true);
  assert.equal(detectPartial({ pagina_completa: false }, [flag("pagina_completa", false)]), true);
  assert.equal(detectPartial({ pagina_completa: true }, [flag("pagina_completa", false)]), false);
});

test("detectPartial: arrays con [] y next_cursor", () => {
  assert.equal(detectPartial({ por_agente: [{ muestra: { parcial: false } }, { muestra: { parcial: true } }] }, [flag("por_agente[].muestra.parcial")]), true);
  assert.equal(detectPartial({ next_cursor: "abc" }, [flag("next_cursor", "non-null")]), true);
  assert.equal(detectPartial({ next_cursor: null }, [flag("next_cursor", "non-null")]), false);
  assert.equal(detectPartial({ next_cursor: "" }, [flag("next_cursor", "non-null")]), false);
  assert.equal(detectPartial({ x: 1 }, []), false);
});

test("detectPartialByName", () => {
  assert.equal(detectPartialByName({ truncado: true }), true);
  assert.equal(detectPartialByName({ muestra: { parcial: true } }), true);
  assert.equal(detectPartialByName({ muestra_parcial: true }), true);
  assert.equal(detectPartialByName({ pagina_completa: false }), true);
  assert.equal(detectPartialByName({ next_cursor: "x" }), true);
  assert.equal(detectPartialByName({}), false);
});

test("classifyResult", () => {
  assert.deepEqual(classifyResult({ ok: false, error: "timeout" }), { state: "failed", message: "timeout" });
  assert.deepEqual(classifyResult({ ok: true, data: { mensaje: "TODO", params_recibidos: {}, motivo_bloqueo: "x" } }), { state: "stub" });
  assert.deepEqual(classifyResult({ ok: true, data: { items: [], total: 0, error: "HubSpot 401" } }), { state: "data_error", message: "HubSpot 401" });
  assert.deepEqual(classifyResult({ ok: true, data: { found: false, session_id: "s" } }), { state: "not_found" });
  assert.deepEqual(classifyResult({ ok: true, data: {} }), { state: "empty" });
  assert.deepEqual(classifyResult({ ok: true, data: { items: [{ a: 1 }] } }), { state: "ok" });
  assert.deepEqual(classifyResult({ ok: false }), { state: "failed", message: "Error desconocido" });
  assert.deepEqual(classifyResult({ ok: true, data: null }), { state: "empty" });
  assert.deepEqual(classifyResult({ ok: false, data: { mensaje: "TODO", motivo_bloqueo: "x" } }), { state: "failed", message: "Error desconocido" });
});
