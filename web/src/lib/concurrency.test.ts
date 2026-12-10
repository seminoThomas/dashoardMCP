import { test } from "node:test";
import assert from "node:assert/strict";
import { createLimiter, mapWithLimit } from "./concurrency";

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

test("mapWithLimit por separado NO limita en total (por eso hace falta un limitador compartido)", async () => {
  const t = tracker();
  const job = async (x: number) => { t.enter(); await tick(); t.exit(); return x; };
  await Promise.all([mapWithLimit([1, 2, 3], 2, job), mapWithLimit([4, 5, 6], 2, job)]);
  assert.equal(t.max, 4);
});

test("createLimiter: dos tandas concurrentes sobre el mismo limitador nunca superan el límite", async () => {
  const limiter = createLimiter(2);
  const t = tracker();
  const job = (x: number) => limiter.run(async () => { t.enter(); await tick(); t.exit(); return x; });
  const a = Promise.all([1, 2, 3, 4].map(job));
  const b = Promise.all([5, 6, 7, 8].map(job));
  assert.deepEqual(await a, [1, 2, 3, 4]);
  assert.deepEqual(await b, [5, 6, 7, 8]);
  assert.equal(t.max, 2);
});

test("createLimiter: un fallo libera el cupo y propaga el error", async () => {
  const limiter = createLimiter(1);
  await assert.rejects(() => limiter.run(async () => { throw new Error("boom"); }), { message: "boom" });
  assert.equal(await limiter.run(async () => 7), 7);
});

test("createLimiter: respeta el orden de llegada (FIFO) y limit < 1 es 1", async () => {
  const limiter = createLimiter(0);
  const order: number[] = [];
  await Promise.all([1, 2, 3].map((x) => limiter.run(async () => { order.push(x); await tick(); })));
  assert.deepEqual(order, [1, 2, 3]);
});

test("createLimiter: una llamada síncrona justo al liberar no se cuela delante de la cola", async () => {
  const limiter = createLimiter(1);
  const t = tracker();
  const job = async () => { t.enter(); await tick(); t.exit(); };
  const first = limiter.run(job);
  const second = limiter.run(job);
  await first;                       // al resolver `first` el cupo ya pasó a `second`
  const third = limiter.run(job);
  await Promise.all([second, third]);
  assert.equal(t.max, 1);
});
