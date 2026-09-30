import { test } from "node:test";
import assert from "node:assert/strict";
import { createSseParser } from "./sse";

test("parsea eventos completos", () => {
  const p = createSseParser();
  assert.deepEqual(p.feed("event: text\ndata: {\"a\":1}\n\nevent: done\ndata: {}\n\n"), [
    { event: "text", data: "{\"a\":1}" },
    { event: "done", data: "{}" },
  ]);
});

test("junta eventos partidos entre chunks", () => {
  const p = createSseParser();
  assert.deepEqual(p.feed("event: te"), []);
  assert.deepEqual(p.feed("xt\ndata: hol"), []);
  assert.deepEqual(p.feed("a\n\n"), [{ event: "text", data: "hola" }]);
});

test("tolera CRLF, incluso partido en el medio", () => {
  const p = createSseParser();
  assert.deepEqual(p.feed("event: x\r\ndata: 1\r"), []);
  assert.deepEqual(p.feed("\n\r\n"), [{ event: "x", data: "1" }]);
});

test("ignora bloques sin data y usa 'message' por defecto", () => {
  const p = createSseParser();
  assert.deepEqual(p.feed(": comentario\n\ndata: sola\n\n"), [{ event: "message", data: "sola" }]);
});
