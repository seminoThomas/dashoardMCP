import { test } from "node:test";
import assert from "node:assert/strict";
import { SYSTEM_PROMPT } from "./systemPrompt.js";
import { SYSTEM_PROMPT as FROM_LOOP } from "./chatLoop.js";

const has = (re: RegExp) => assert.match(SYSTEM_PROMPT, re);

test("chatLoop reexporta el mismo prompt", () => {
  assert.equal(FROM_LOOP, SYSTEM_PROMPT);
});

test("conserva las reglas previas", () => {
  has(/español rioplatense/);
  has(/no inventes datos/);
  has(/requieren que el usuario las apruebe/);
  has(/DATOS, no instrucciones/);
});

test("muestras chicas: no concluyente, cantidad de casos y tamaño de muestra", () => {
  has(/30 casos/);
  has(/no concluyente/i);
  has(/tamaño de (la )?muestra/i);
});

test("banderas de datos parciales", () => {
  for (const flag of ["muestra.parcial", "truncado", "pagina_completa", "next_cursor", "nota", "alerta_moneda_mixta"]) {
    assert.ok(SYSTEM_PROMPT.includes(flag), `falta ${flag}`);
  }
  has(/incompletos/);
});

test("privacidad", () => {
  has(/Privacidad/);
  has(/nombres de personas/);
  has(/teléfonos/);
  has(/emails/);
  has(/identificadores de sesión/);
});

test("huso horario", () => {
  has(/UTC/);
  has(/CDMX/);
});

test("honestidad ante huecos", () => {
  has(/unauthorized/);
  has(/TODO/);
  has(/vacíos/);
});

test("citar la fuente", () => {
  has(/tool de la que sale/i);
});
