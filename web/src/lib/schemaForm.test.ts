import { test } from "node:test";
import assert from "node:assert/strict";
import { buildArgs, fieldsFromSchema } from "./schemaForm";

const schema = {
  type: "object",
  required: ["email", "n"],
  properties: {
    email: { type: "string", description: "Email" },
    n: { type: "integer" },
    ratio: { type: "number" },
    activo: { type: "boolean" },
    modo: { type: "string", enum: ["hour", "day"] },
    extra: { type: "array" },
  },
};

test("fieldsFromSchema infiere tipo, requerido, enum y cae a json", () => {
  const fields = fieldsFromSchema(schema);
  const by = Object.fromEntries(fields.map((f) => [f.name, f]));
  assert.equal(by.email.kind, "string");
  assert.equal(by.email.required, true);
  assert.equal(by.email.description, "Email");
  assert.equal(by.n.kind, "integer");
  assert.equal(by.ratio.kind, "number");
  assert.equal(by.activo.kind, "boolean");
  assert.deepEqual(by.modo.options, ["hour", "day"]);
  assert.equal(by.modo.kind, "enum");
  assert.equal(by.extra.kind, "json");
  assert.deepEqual(fieldsFromSchema(undefined), []);
});

test("buildArgs omite vacíos opcionales y convierte tipos", () => {
  const fields = fieldsFromSchema(schema);
  const { args, errors } = buildArgs(fields, { email: " a@b.c ", n: "3", ratio: "", activo: true, modo: "day", extra: "[1,2]" });
  assert.deepEqual(errors, {});
  assert.deepEqual(args, { email: "a@b.c", n: 3, activo: true, modo: "day", extra: [1, 2] });
});

test("buildArgs marca requeridos vacíos, números y JSON inválidos", () => {
  const fields = fieldsFromSchema(schema);
  const { errors } = buildArgs(fields, { email: "", n: "tres", extra: "{no" });
  assert.equal(errors.email, "Requerido");
  assert.equal(errors.n, "Número inválido");
  assert.equal(errors.extra, "JSON inválido");
});

test("buildArgs exige enteros en campos integer", () => {
  const fields = fieldsFromSchema({ type: "object", properties: { n: { type: "integer" } } });
  assert.equal(buildArgs(fields, { n: "1.5" }).errors.n, "Debe ser un entero");
  assert.deepEqual(buildArgs(fields, { n: "2" }).args, { n: 2 });
});
