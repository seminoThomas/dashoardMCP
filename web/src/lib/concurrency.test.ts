import { test } from "node:test";
import assert from "node:assert/strict";
import { mapWithLimit } from "./concurrency";

function tracker() {
  let active = 0, max = 0;
  return {
    enter() { active++; max = Math.max(max, active); },
    exit() { active--; },
    get max() { return max; },
  };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test("nunca más de N simultáneos y preserva el orden", async () => {
  const t = tracker();
  const res = await mapWithLimit([0, 1, 2, 3, 4, 5], 2, async (x) => { t.enter(); await tick(); t.exit(); return x * 2; });
  assert.equal(t.max, 2);
  assert.deepEqual(res, [0, 2, 4, 6, 8, 10]);
});

test("lista vacía", async () => {
  assert.deepEqual(await mapWithLimit([], 2, async () => 1), []);
});

test("limit < 1 se trata como 1", async () => {
  for (const limit of [0, -3]) {
    const t = tracker();
    await mapWithLimit([1, 2, 3], limit, async (x) => { t.enter(); await tick(); t.exit(); return x; });
    assert.equal(t.max, 1, String(limit));
  }
});

test("limit mayor que los ítems no crea de más", async () => {
  const t = tracker();
  await mapWithLimit([1, 2, 3], 10, async (x) => { t.enter(); await tick(); t.exit(); return x; });
  assert.equal(t.max, 3);
});

test("si fn lanza, la promesa rechaza", async () => {
  await assert.rejects(() => mapWithLimit([1, 2], 2, async () => { throw new Error("boom"); }), { message: "boom" });
});
