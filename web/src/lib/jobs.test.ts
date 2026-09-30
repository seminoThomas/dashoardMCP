import { test } from "node:test";
import assert from "node:assert/strict";
import { pollJob, type JobInfo } from "./jobs";

function clock() {
  const c = { t: 0 };
  return { c, now: () => c.t, sleep: async (ms: number) => void (c.t += ms) };
}

test("termina en done cuando el job completa", async () => {
  const { now, sleep } = clock();
  const seq: JobInfo[] = [{ status: "pending" }, { status: "running" }, { status: "done", result: { ok: 1 } }];
  let i = 0;
  const r = await pollJob(async () => seq[i++], { intervalMs: 100, timeoutMs: 10_000, now, sleep });
  assert.equal(r.outcome, "done");
  assert.deepEqual(r.job?.result, { ok: 1 });
});

test("termina en error cuando el job falla", async () => {
  const { now, sleep } = clock();
  const r = await pollJob(async () => ({ status: "error", error: "x" }), { intervalMs: 100, timeoutMs: 1000, now, sleep });
  assert.equal(r.outcome, "error");
});

test("un job que no termina corta por tiempo y reporta timeout", async () => {
  const { now, sleep, c } = clock();
  const r = await pollJob(async () => ({ status: "running" }), { intervalMs: 500, timeoutMs: 2000, now, sleep });
  assert.equal(r.outcome, "timeout");
  assert.equal(r.job?.status, "running");
  assert.ok(c.t >= 2000);
});
