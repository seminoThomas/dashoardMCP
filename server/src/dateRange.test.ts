import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_ABSOLUTE_DAYS, dayNumber, isRealDay, validateAbsoluteRange } from "./dateRange.js";

test("isRealDay: formato y calendario real", () => {
  assert.equal(isRealDay("2026-10-07"), true);
  assert.equal(isRealDay("2024-02-29"), true);
  assert.equal(isRealDay("2026-02-31"), false);
  assert.equal(isRealDay("2025-02-29"), false);
  assert.equal(isRealDay("2026-13-01"), false);
  assert.equal(isRealDay("2026-1-1"), false);
  assert.equal(isRealDay(""), false);
  assert.equal(isRealDay("hola"), false);
});

test("dayNumber: días consecutivos difieren en 1", () => {
  assert.equal(dayNumber("2026-03-01") - dayNumber("2026-02-28"), 1);
  assert.equal(dayNumber("2024-03-01") - dayNumber("2024-02-28"), 2);
});

test("validateAbsoluteRange: válido devuelve null", () => {
  assert.equal(validateAbsoluteRange("2026-10-01", "2026-10-07"), null);
  assert.equal(validateAbsoluteRange("2026-10-01", "2026-10-01"), null);
});

test("validateAbsoluteRange: ancho máximo 90 días inclusive", () => {
  assert.equal(MAX_ABSOLUTE_DAYS, 90);
  assert.equal(validateAbsoluteRange("2026-07-01", "2026-09-28"), null);          // 90 días
  assert.equal(validateAbsoluteRange("2026-07-01", "2026-09-29"), "El rango no puede superar 90 días.");  // 91
});

test("validateAbsoluteRange: mensajes en español", () => {
  assert.equal(validateAbsoluteRange("2026-02-31", "2026-03-05"), "La fecha «Desde» no es válida. Usá el formato AAAA-MM-DD.");
  assert.equal(validateAbsoluteRange("2026-03-01", "nada"), "La fecha «Hasta» no es válida. Usá el formato AAAA-MM-DD.");
  assert.equal(validateAbsoluteRange("2026-10-08", "2026-10-01"), "La fecha «Desde» no puede ser posterior a «Hasta».");
});
