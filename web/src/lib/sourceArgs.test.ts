import { test } from "node:test";
import assert from "node:assert/strict";
import { setSourceArg } from "./sourceArgs";
import type { Field } from "./schemaForm";

const f = (name: string, kind: Field["kind"], extra: Partial<Field> = {}): Field => ({ name, label: name, kind, required: false, ...extra });

test("integer '48' se guarda como número", () => {
  const r = setSourceArg([f("hours", "integer")], {}, "hours", "48");
  assert.deepEqual(r.args, { hours: 48 });
  assert.equal(r.error, undefined);
});

test("'4.5' en integer: error y args sin cambio", () => {
  const prev = { hours: 24 };
  const r = setSourceArg([f("hours", "integer")], prev, "hours", "4.5");
  assert.equal(r.error, "Debe ser un entero");
  assert.deepEqual(r.args, { hours: 24 });
});

test("no numérico: Número inválido y args sin cambio", () => {
  const r = setSourceArg([f("n", "number")], { n: 1 }, "n", "abc");
  assert.equal(r.error, "Número inválido");
  assert.deepEqual(r.args, { n: 1 });
  assert.deepEqual(setSourceArg([f("n", "number")], {}, "n", " 4.5 ").args, { n: 4.5 });
});

test("vaciar un campo opcional elimina la clave", () => {
  const r = setSourceArg([f("hours", "integer"), f("q", "string")], { hours: 48, q: "x" }, "hours", "  ");
  assert.deepEqual(r.args, { q: "x" });
  assert.equal(r.error, undefined);
  assert.ok(!("hours" in r.args));
});

test("campo requerido vacío: error Requerido y sin clave", () => {
  const r = setSourceArg([f("q", "string", { required: true })], { q: "x" }, "q", "");
  assert.equal(r.error, "Requerido");
  assert.deepEqual(r.args, {});
});

test("string se recorta; enum guarda el string de la opción", () => {
  assert.deepEqual(setSourceArg([f("q", "string")], {}, "q", "  hola ").args, { q: "hola" });
  assert.deepEqual(setSourceArg([f("s", "enum", { options: ["a", "b"] })], {}, "s", "b").args, { s: "b" });
  assert.deepEqual(setSourceArg([f("s", "enum", { options: ["a", "b"] })], { s: "b" }, "s", "").args, {});
});

test("boolean guarda true/false", () => {
  assert.deepEqual(setSourceArg([f("b", "boolean")], {}, "b", true).args, { b: true });
  assert.deepEqual(setSourceArg([f("b", "boolean")], { b: true }, "b", false).args, { b: false });
});

test("json válido se parsea; inválido no se guarda", () => {
  assert.deepEqual(setSourceArg([f("j", "json")], {}, "j", '{"a":1}').args, { j: { a: 1 } });
  const bad = setSourceArg([f("j", "json")], { j: [1] }, "j", "{");
  assert.equal(bad.error, "JSON inválido");
  assert.deepEqual(bad.args, { j: [1] });
});

test("no muta los args de entrada y conserva otras claves", () => {
  const prev = { a: 1 };
  const r = setSourceArg([f("a", "integer"), f("b", "integer")], prev, "b", "2");
  assert.deepEqual(r.args, { a: 1, b: 2 });
  assert.deepEqual(prev, { a: 1 });
});
