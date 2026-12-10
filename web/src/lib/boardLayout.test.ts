import { test } from "node:test";
import assert from "node:assert/strict";
import { cardClass, moveWidget, nextOrder, sortedWidgets } from "./boardLayout";

const w = (id: string, order: number, span: 1 | 2 = 1) => ({ id, layout: { order, span } });

test("sortedWidgets ordena por order estable", () => {
  const ws = [w("c", 2), w("a", 0), w("b", 1)];
  assert.deepEqual(sortedWidgets(ws).map((x) => x.id), ["a", "b", "c"]);
  const tie = [w("x", 0), w("y", 0)];
  assert.deepEqual(sortedWidgets(tie).map((x) => x.id), ["x", "y"]);
});

test("moveWidget intercambia órdenes", () => {
  const ws = [w("a", 0), w("b", 1), w("c", 2)];
  const up = moveWidget(ws, "c", "up");
  assert.deepEqual(up.map((x) => [x.id, x.layout.order]), [["a", 0], ["b", 2], ["c", 1]]);
  assert.equal(moveWidget(ws, "a", "up"), ws);
  assert.equal(moveWidget(ws, "c", "down"), ws);
});

test("nextOrder y cardClass", () => {
  assert.equal(nextOrder([]), 0);
  assert.equal(nextOrder([w("a", 0), w("b", 4)]), 5);
  assert.equal(cardClass(w("a", 0, 2)), "card widget span-2");
  assert.equal(cardClass(w("a", 0, 1)), "card widget");
});

test("moveWidget con order duplicados cambia el orden visual (BAJO-03)", () => {
  const ws = [w("a", 0), w("b", 0), w("c", 0)];
  const down = moveWidget(ws, "a", "down");
  assert.deepEqual(sortedWidgets(down).map((x) => x.id), ["b", "a", "c"]);
  const up = moveWidget(ws, "c", "up");
  assert.deepEqual(sortedWidgets(up).map((x) => x.id), ["a", "c", "b"]);
  assert.equal(new Set(down.map((x) => x.layout.order)).size, 3);       // quedan órdenes distintos
});

test("moveWidget sin duplicados no toca los órdenes de los demás", () => {
  const ws = [w("a", 0), w("b", 5), w("c", 9)];
  const up = moveWidget(ws, "c", "up");
  assert.deepEqual(up.map((x) => [x.id, x.layout.order]), [["a", 0], ["b", 9], ["c", 5]]);
});
