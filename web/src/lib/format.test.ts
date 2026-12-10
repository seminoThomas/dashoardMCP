import { test } from "node:test";
import assert from "node:assert/strict";
import { formatByUnit, formatDuration, formatMoney, formatNumber, formatValue, humanizeKey } from "./format";

test("humanizeKey: snake_case a texto legible, con diccionario para claves conocidas", () => {
  assert.equal(humanizeKey("sesiones_totales"), "Sesiones totales");
  assert.equal(humanizeKey("tasa_lead_a_registro_pct"), "Tasa lead → registro");
  assert.equal(humanizeKey("leads_registrados_hubspot"), "Registrados en HubSpot");
  assert.equal(humanizeKey("algoRaro"), "Algo raro");
});

test("formatNumber usa separadores de miles es-MX y hasta 1 decimal", () => {
  assert.equal(formatNumber(34208019), "34,208,019");
  assert.equal(formatNumber(9.54), "9.5");
});

test("formatMoney abrevia montos grandes y respeta la moneda", () => {
  assert.equal(formatMoney(6579011.76, "MXN"), "$6.58 M MXN");
  assert.equal(formatMoney(32632.76, "MXN"), "$32.6 mil MXN");
  assert.equal(formatMoney(950, "USD"), "$950 USD");
});

test("formatDuration elige la unidad más legible", () => {
  assert.equal(formatDuration(41), "41 ms");
  assert.equal(formatDuration(1344), "1.3 s");
  assert.equal(formatDuration(125_000), "2.1 min");
  assert.equal(formatDuration(34_208_019), "9.5 h");
  assert.equal(formatDuration(3 * 86_400_000), "3 días");
});

test("formatValue: vacíos, booleanos, porcentajes y objetos", () => {
  assert.equal(formatValue(null), "—");
  assert.equal(formatValue(true), "Sí");
  assert.equal(formatValue(100, "tasa_lead_a_registro_pct"), "100%");
  assert.equal(formatValue(34208019, "tiempo_respuesta_promedio_ms"), "9.5 h");
  assert.equal(formatValue({ MXN: 65 }), "MXN: 65");
  assert.equal(formatValue([]), "—");
});

test("formatByUnit", () => {
  assert.equal(formatByUnit(15, "pct"), "15%");
  assert.equal(formatByUnit(2.5, "s"), "2.5 s");
  assert.equal(formatByUnit(null, "mxn"), "—");
  assert.equal(formatByUnit(1_500_000, "mxn"), "$1.5 M");
  assert.equal(formatByUnit(undefined), "—");
  assert.equal(formatByUnit(NaN), "—");
  assert.equal(formatByUnit(Infinity), "—");
  assert.equal(formatByUnit(3, "count"), "3");
  assert.equal(formatByUnit(3, "score"), "3");
  assert.equal(formatByUnit(3), "3");
  assert.equal(formatByUnit(500, "ms"), "500 ms");
  assert.equal(formatByUnit(1.5, "h"), "1.5 h");
});

test("humanizeKey: claves del prototipo no devuelven funciones", () => {
  for (const k of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
    const out = humanizeKey(k);
    assert.equal(typeof out, "string", k);
    assert.ok(!out.includes("native code"), k);
  }
  assert.equal(humanizeKey("constructor"), "Constructor");
  assert.equal(humanizeKey("total_eventos"), "Total de eventos");
});
