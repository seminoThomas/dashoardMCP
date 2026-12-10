import { test } from "node:test";
import assert from "node:assert/strict";
import type { Warning } from "./join";
import { extraRunWarnings, orderWarnings } from "./warnings";

const w = (code: Warning["code"], severity: Warning["severity"], message: string, source?: string): Warning =>
  ({ code, severity, message, ...(source ? { source } : {}) });

test("run.warnings que no están en model.warnings se muestran (fuente fallida con su mensaje)", () => {
  const failed = w("source_failed", "warn", "La fuente b falló: timeout", "b");
  const run = { model: { warnings: [] as Warning[] }, warnings: [failed] };
  assert.deepEqual(extraRunWarnings(run), [failed]);
});

test("no duplica los avisos que ya dibuja el modelo", () => {
  const partial = w("partial_sample", "warn", "Muestra parcial en a", "a");
  const stub = w("source_stub", "warn", "La fuente a todavía no está implementada.", "a");
  const run = { model: { warnings: [partial] }, warnings: [stub, partial] };
  assert.deepEqual(extraRunWarnings(run), [stub]);
});

test("conserva los avisos de ejecución de la spec: promedio, grano, descartadas y huso", () => {
  const list = [
    w("non_additive_agg", "info", 'La medida "Tasa" es una tasa: se usó promedio en lugar de suma.', "a"),
    w("finer_than_source", "warn", "La fuente a ya viene agrupada por día: no se puede abrir por hora.", "a"),
    w("dropped_no_key", "info", "Se descartaron 3 filas de a sin día.", "a"),
    w("utc_bucket_shift", "warn", "La fuente a agrupa en UTC pero sus fechas llegan en hora de CDMX: el día puede estar corrido.", "a"),
    w("source_empty", "info", "La fuente b no devolvió filas.", "b"),
  ];
  const out = extraRunWarnings({ model: { warnings: [] }, warnings: list });
  assert.equal(out.length, 5);
  assert.deepEqual(out.map((x) => x.severity), ["warn", "warn", "info", "info", "info"]);   // warn primero
});

test("solo descuenta una vez por aviso del modelo y quita repetidos exactos", () => {
  const a = w("source_empty", "info", "La fuente a no devolvió filas.", "a");
  const run = { model: { warnings: [a] }, warnings: [a, a, a] };
  assert.deepEqual(extraRunWarnings(run), [a]);
});

test("misma code y mensaje en otra fuente no se considera duplicado", () => {
  const a = w("source_empty", "info", "msg", "a");
  const b = w("source_empty", "info", "msg", "b");
  assert.deepEqual(extraRunWarnings({ model: { warnings: [a] }, warnings: [a, b] }), [b]);
});

test("orderWarnings pone warn antes que info sin perder el orden relativo", () => {
  const i1 = w("source_empty", "info", "1"), x = w("source_failed", "warn", "2"), i2 = w("dropped_no_key", "info", "3"), y = w("source_stub", "warn", "4");
  assert.deepEqual(orderWarnings([i1, x, i2, y]).map((q) => q.message), ["2", "4", "1", "3"]);
});

test("sin avisos extra devuelve lista vacía", () => {
  assert.deepEqual(extraRunWarnings({ model: { warnings: [] }, warnings: [] }), []);
});
