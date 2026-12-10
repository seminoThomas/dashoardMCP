import { test } from "node:test";
import assert from "node:assert/strict";
import { RANGE_PRESETS, absoluteToRange, addDays, dateInputBounds, defaultAbsoluteRange, formatRangeLabel, rangeFromSelect, rangeSelectValue, resolveRange, todayCdmx, validateRange } from "./dateRange";

test("absoluteToRange: CDMX UTC-6, to exclusivo = inicio del día siguiente", () => {
  assert.deepEqual(absoluteToRange({ from: "2026-10-01", to: "2026-10-07" }), { from: "2026-10-01T06:00:00.000Z", to: "2026-10-08T06:00:00.000Z" });
});

test("absoluteToRange: un solo día y cruce de mes/año/bisiesto", () => {
  assert.deepEqual(absoluteToRange({ from: "2026-10-05", to: "2026-10-05" }), { from: "2026-10-05T06:00:00.000Z", to: "2026-10-06T06:00:00.000Z" });
  assert.equal(absoluteToRange({ from: "2026-12-30", to: "2026-12-31" }).to, "2027-01-01T06:00:00.000Z");
  assert.equal(absoluteToRange({ from: "2024-02-28", to: "2024-02-29" }).to, "2024-03-01T06:00:00.000Z");
});

test("absoluteToRange: sin horario de verano en verano (UTC-6 fijo)", () => {
  assert.equal(absoluteToRange({ from: "2026-07-15", to: "2026-07-15" }).from, "2026-07-15T06:00:00.000Z");
});

test("todayCdmx: usa UTC-6", () => {
  assert.equal(todayCdmx(new Date("2026-10-08T05:59:59Z")), "2026-10-07");
  assert.equal(todayCdmx(new Date("2026-10-08T06:00:00Z")), "2026-10-08");
  assert.equal(todayCdmx(new Date("2026-10-08T23:30:00Z")), "2026-10-08");
});

test("addDays: cruza meses y años", () => {
  assert.equal(addDays("2026-10-01", -1), "2026-09-30");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-10-08", -89), "2026-07-11");
});

test("defaultAbsoluteRange: últimos 7 días terminando hoy en CDMX", () => {
  assert.deepEqual(defaultAbsoluteRange(new Date("2026-10-08T12:00:00Z")), { kind: "absolute", from: "2026-10-02", to: "2026-10-08" });
});

test("validateRange: relative siempre válido; absolute usa los mismos mensajes del servidor", () => {
  const now = new Date("2026-10-08T12:00:00Z");
  assert.equal(validateRange({ kind: "relative", days: 7 }, now), null);
  assert.equal(validateRange({ kind: "absolute", from: "2026-10-01", to: "2026-10-07" }, now), null);
  assert.equal(validateRange({ kind: "absolute", from: "2026-10-08", to: "2026-10-01" }, now), "La fecha «Desde» no puede ser posterior a «Hasta».");
  assert.equal(validateRange({ kind: "absolute", from: "2026-02-31", to: "2026-10-01" }, now), "La fecha «Desde» no es válida. Usá el formato AAAA-MM-DD.");
  assert.equal(validateRange({ kind: "absolute", from: "2026-01-01", to: "2026-10-01" }, now), "El rango no puede superar 90 días.");
  assert.equal(validateRange({ kind: "absolute", from: "2026-10-01", to: "2026-10-09" }, now), "La fecha «Hasta» no puede ser futura.");
});

test("dateInputBounds: min/max coherentes con 90 días y hoy", () => {
  const now = new Date("2026-10-08T12:00:00Z");
  assert.deepEqual(dateInputBounds({ from: "2026-10-02", to: "2026-10-08" }, now), {
    from: { min: "2026-07-11", max: "2026-10-08" },
    to: { min: "2026-10-02", max: "2026-10-08" },
  });
  const b = dateInputBounds({ from: "2026-09-01", to: "2026-09-10" }, now);
  assert.deepEqual(b.to, { min: "2026-09-01", max: "2026-10-08" });     // from+89 = 2026-11-29 > hoy
  assert.deepEqual(b.from, { min: "2026-06-13", max: "2026-09-10" });
  const c = dateInputBounds({ from: "2026-06-01", to: "2026-06-05" }, now);
  assert.equal(c.to.max, "2026-08-29");                                    // from+89 < hoy
});

test("select de rango: valor actual y cambio de opción", () => {
  const now = new Date("2026-10-08T12:00:00Z");
  assert.deepEqual(RANGE_PRESETS.map((p) => p.value), ["1", "7", "30", "custom"]);
  assert.equal(rangeSelectValue({ kind: "relative", days: 7 }), "7");
  assert.equal(rangeSelectValue({ kind: "relative", days: 14 }), "custom-relative");
  assert.equal(rangeSelectValue({ kind: "absolute", from: "2026-10-01", to: "2026-10-02" }), "custom");
  assert.deepEqual(rangeFromSelect("30", now), { kind: "relative", days: 30 });
  assert.deepEqual(rangeFromSelect("custom", now), { kind: "absolute", from: "2026-10-02", to: "2026-10-08" });
  const abs = { kind: "absolute", from: "2026-09-01", to: "2026-09-05" } as const;
  assert.deepEqual(rangeFromSelect("custom", now, abs), abs);       // ya era personalizado: se conserva
});

test("formatRangeLabel", () => {
  assert.equal(formatRangeLabel({ kind: "absolute", from: "2026-10-01", to: "2026-10-07" }), "01/10/2026 – 07/10/2026");
  assert.equal(formatRangeLabel({ kind: "relative", days: 1 }), "Últimas 24 h");
  assert.equal(formatRangeLabel({ kind: "relative", days: 7 }), "Últimos 7 días");
});

test("resolveRange: relative redondea a la hora; absolute es determinista", () => {
  const now = new Date("2026-10-02T15:04:05Z");
  assert.deepEqual(resolveRange({ kind: "relative", days: 1 }, now), { from: "2026-10-01T16:00:00.000Z", to: "2026-10-02T16:00:00.000Z" });
  const abs = { kind: "absolute", from: "2026-10-01", to: "2026-10-07" } as const;
  assert.deepEqual(resolveRange(abs, now), resolveRange(abs, new Date("2030-01-01T00:00:00Z")));
});
