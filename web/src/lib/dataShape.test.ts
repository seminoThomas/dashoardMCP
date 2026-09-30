import { test } from "node:test";
import assert from "node:assert/strict";
import { detectShape } from "./dataShape";

test("vacío y escalar", () => {
  assert.deepEqual(detectShape(null), { kind: "empty" });
  assert.deepEqual(detectShape([]), { kind: "empty" });
  assert.deepEqual(detectShape(42), { kind: "scalar", value: 42 });
});

test("array de objetos con etiqueta y número pocos → barras", () => {
  const s = detectShape([
    { etapa: "sesiones", total: 100 },
    { etapa: "leads", total: 40 },
  ]);
  assert.equal(s.kind, "bars");
  assert.ok(s.kind === "bars" && s.label === "etapa" && s.value === "total" && s.rows.length === 2);
});

test("array de objetos sin columna numérica → tabla", () => {
  const s = detectShape([{ a: "x", b: "y" }]);
  assert.equal(s.kind, "table");
  assert.ok(s.kind === "table" && s.columns.join() === "a,b");
});

test("muchas filas → tabla aunque haya número", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ name: `n${i}`, count: i }));
  assert.equal(detectShape(rows).kind, "table");
});

test("array de primitivos → tabla de una columna", () => {
  const s = detectShape(["a", "b"]);
  assert.ok(s.kind === "table" && s.columns.join() === "value" && s.rows.length === 2);
});

test("objeto con un array de objetos adentro usa ese array", () => {
  const s = detectShape({ total: 2, items: [{ id: 1, nombre: "a" }, { id: 2, nombre: "b" }] });
  assert.ok(s.kind === "bars" || s.kind === "table");
});

test("objeto plano → pares clave/valor", () => {
  const s = detectShape({ total: 10, tasa: 0.5 });
  assert.ok(s.kind === "kv" && s.entries.length === 2);
});
