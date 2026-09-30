import { test } from "node:test";
import assert from "node:assert/strict";
import { redactSecrets } from "./redact.js";

test("reemplaza un secreto literal de 8+ caracteres", () => {
  assert.equal(redactSecrets("falló con s3cr3t-value-xyz en el host", ["s3cr3t-value-xyz"]), "falló con [redacted] en el host");
});

test("ignora secretos cortos o vacíos", () => {
  assert.equal(redactSecrets("clave abc123 ok", ["abc123", ""]), "clave abc123 ok");
});

test("redacta tokens Bearer", () => {
  assert.equal(redactSecrets("401 Bearer abc.def-123 inválido", []), "401 [redacted] inválido");
});

test("redacta una key sk- completa", () => {
  assert.equal(redactSecrets("key sk-proj_AbCdEf1234567890 mala", []), "key [redacted] mala");
});

test("redacta una key sk- parcialmente enmascarada", () => {
  assert.equal(redactSecrets("Incorrect API key provided: sk-abcd…wxyz", []), "Incorrect API key provided: [redacted]");
});

test("no toca texto normal", () => {
  for (const t of ["task-list", "desk-top", "una oración normal sin secretos"]) assert.equal(redactSecrets(t, ["s3cr3t-value-xyz"]), t);
});

test("redacta varias ocurrencias en un string", () => {
  assert.equal(
    redactSecrets("s3cr3t-value-xyz y Bearer tok.en1 y sk-abcd…wxyz y s3cr3t-value-xyz", ["s3cr3t-value-xyz"]),
    "[redacted] y [redacted] y [redacted] y [redacted]",
  );
});
