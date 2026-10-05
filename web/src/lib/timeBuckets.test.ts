import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketTime, grainRank, isFinerThan } from "./timeBuckets";

test("bucketTime usa el reloj local del string (no convierte a UTC)", () => {
  assert.equal(bucketTime("2026-10-01T23:30:00-06:00", "day"), "2026-10-01");
  assert.equal(bucketTime("2026-10-01T23:30:00-06:00", "hour"), "2026-10-01T23");
  assert.equal(bucketTime("2026-10-02T03:00:00Z", "day"), "2026-10-02");
  assert.equal(bucketTime("2026-10-01 14:05:00", "hour"), "2026-10-01T14");
});

test("bucketTime semana usa el lunes", () => {
  assert.equal(bucketTime("2026-10-04", "week"), "2026-09-28"); // domingo
  assert.equal(bucketTime("2026-10-05", "week"), "2026-10-05"); // lunes
});

test("bucketTime: hour requiere hora", () => {
  assert.equal(bucketTime("2026-10-01", "hour"), null);
});

test("bucketTime inválidos → null", () => {
  for (const v of [null, undefined, "", 1_790_000_000_000, "2026-13-40", "2026-02-30"]) {
    assert.equal(bucketTime(v, "day"), null, JSON.stringify(v));
  }
});

test("grainRank e isFinerThan", () => {
  assert.equal(grainRank("hour"), 0);
  assert.equal(grainRank("week"), 2);
  assert.equal(isFinerThan("hour", "day"), true);
  assert.equal(isFinerThan("day", "day"), false);
  assert.equal(isFinerThan("week", "day"), false);
  assert.equal(isFinerThan("hour", undefined), false);
});
