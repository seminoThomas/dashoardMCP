import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, boardsApi, callToolForWidget } from "./api";
import type { BoardInput } from "./boardTypes";

type Captured = { url: string; init: RequestInit };

function stubFetch(t: { mock: { method: unknown } }, respond: (url: string, init: RequestInit) => Promise<Response> | Response, captured: Captured[] = []) {
  (t.mock.method as (o: object, k: string, fn: unknown) => void)(globalThis, "fetch", async (url: string, init: RequestInit) => { captured.push({ url, init }); return respond(url, init); });
  return captured;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("callToolForWidget devuelve el result en ok", async (t) => {
  const captured = stubFetch(t, () => json({ status: "ok", result: { ok: true, data: { n: 1 } } }));
  const r = await callToolForWidget("obs__x y", { a: 1 });
  assert.deepEqual(r, { ok: true, data: { n: 1 } });
  assert.equal(captured[0].url, `/api/tools/${encodeURIComponent("obs__x y")}/call`);
  assert.equal(captured[0].init.method, "POST");
  assert.deepEqual(JSON.parse(captured[0].init.body as string), { args: { a: 1 } });
});

test("callToolForWidget 202 → mensaje de aprobación", async (t) => {
  stubFetch(t, () => json({ status: "approval_required", approval: {} }, 202));
  assert.deepEqual(await callToolForWidget("x", {}), { ok: false, error: "La tool requiere aprobación: no se puede usar en un widget" });
});

test("callToolForWidget 202 con catálogo desactualizado → no dice que requiere aprobación", async (t) => {
  stubFetch(t, () => json({ status: "approval_required", approval: {} }, 202));
  const r = await callToolForWidget("x", {}, { catalogStale: true });
  assert.equal(r.ok, false);
  const msg = (r as { error: string }).error;
  assert.ok(!msg.includes("aprobación"), msg);
  assert.match(msg, /no respondió/);
});

test("callToolForWidget 404/502 → error del ApiError", async (t) => {
  stubFetch(t, () => json({ message: "no existe" }, 404));
  assert.deepEqual(await callToolForWidget("x", {}), { ok: false, error: "no existe" });
});

test("callToolForWidget con fetch que rechaza no lanza", async (t) => {
  stubFetch(t, () => { throw new Error("network down"); });
  assert.deepEqual(await callToolForWidget("x", {}), { ok: false, error: "network down" });
});

test("boardsApi.update envía PUT con baseVersion", async (t) => {
  const captured = stubFetch(t, () => json({ board: { id: "b_1" } }));
  const input = { name: "A", widgets: [] } as unknown as BoardInput;
  await boardsApi.update("b_1", input, 3);
  assert.equal(captured[0].url, "/api/boards/b_1");
  assert.equal(captured[0].init.method, "PUT");
  assert.deepEqual(JSON.parse(captured[0].init.body as string), { name: "A", widgets: [], baseVersion: 3 });
});

test("boardsApi.update lanza ApiError con el body del 409", async (t) => {
  stubFetch(t, () => json({ error: "version_conflict", board: { version: 4 } }, 409));
  await assert.rejects(
    () => boardsApi.update("b_1", { name: "A", widgets: [] } as unknown as BoardInput, 3),
    (err: ApiError) => err.status === 409 && (err.body as { board: { version: number } }).board.version === 4,
  );
});

test("boardsApi.remove hace DELETE con id codificado y sin query", async (t) => {
  const captured = stubFetch(t, () => json({ deleted: true }));
  await boardsApi.remove("b_1 x");
  assert.equal(captured[0].url, `/api/boards/${encodeURIComponent("b_1 x")}`);
  assert.equal(captured[0].init.method, "DELETE");
});
