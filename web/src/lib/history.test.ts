import { test } from "node:test";
import assert from "node:assert/strict";
import { trimHistory } from "./history";

type M = { role: "user" | "assistant"; content: string };
const u = (content: string): M => ({ role: "user", content });
const a = (content: string): M => ({ role: "assistant", content });

test("una lista corta queda igual", () => {
  const h = [u("1"), a("2"), u("3")];
  assert.deepEqual(trimHistory(h), h);
});

test("si hay más que el máximo, conserva los últimos N", () => {
  const h = [u("1"), a("2"), u("3"), a("4"), u("5"), a("6")];
  assert.deepEqual(trimHistory(h, { maxMessages: 4 }), [u("3"), a("4"), u("5"), a("6")]);
});

test("trunca el contenido de cada mensaje a maxChars", () => {
  const out = trimHistory([u("x".repeat(30))], { maxChars: 10 });
  assert.equal(out[0].content, "x".repeat(10));
  assert.equal(trimHistory([u("y".repeat(25_000))])[0].content.length, 20_000);
});

test("tras recortar, descarta los assistant iniciales para empezar en user", () => {
  const h = [u("1"), a("2"), u("3"), a("4")];
  assert.deepEqual(trimHistory(h, { maxMessages: 3 }), [u("3"), a("4")]);
});

test("si solo quedan assistant devuelve []", () => {
  assert.deepEqual(trimHistory([u("1"), a("2"), a("3")], { maxMessages: 2 }), []);
});

test("lista vacía devuelve []", () => {
  assert.deepEqual(trimHistory([]), []);
});

test("no muta la entrada", () => {
  const h = [a("a".repeat(50)), u("2"), u("3")];
  const copy = structuredClone(h);
  trimHistory(h, { maxMessages: 2, maxChars: 5 });
  assert.deepEqual(h, copy);
});
