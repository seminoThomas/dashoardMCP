import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWidgetDraft } from "./boardWidgets";

type W = { id?: string; title: string };

test("agrega al final cuando el borrador no tiene id", () => {
  const list: W[] = [{ id: "a", title: "A" }];
  const out = applyWidgetDraft(list, { title: "Nuevo" });
  assert.deepEqual(out, [{ id: "a", title: "A" }, { title: "Nuevo" }]);
});

test("reemplaza por id manteniendo el orden y sin tocar los demás", () => {
  const a = { id: "a", title: "A" }, b = { id: "b", title: "B" }, c = { id: "c", title: "C" };
  const out = applyWidgetDraft([a, b, c], { id: "b", title: "B2" });
  assert.deepEqual(out, [a, { id: "b", title: "B2" }, c]);
  assert.equal(out[0], a);
  assert.equal(out[2], c);
});

test("lanza un error claro si el id ya no existe", () => {
  assert.throws(
    () => applyWidgetDraft<W>([{ id: "a", title: "A" }], { id: "zzz", title: "X" }),
    /El widget que estabas editando ya no existe en el tablero\. Cancelá y volvé a abrirlo\./,
  );
});

test("no muta la lista de entrada", () => {
  const list: W[] = [{ id: "a", title: "A" }];
  const snapshot = JSON.parse(JSON.stringify(list));
  applyWidgetDraft(list, { title: "N" });
  applyWidgetDraft(list, { id: "a", title: "A2" });
  assert.deepEqual(list, snapshot);
});

test("tras quitar otro widget (el índice se corrió) sigue apuntando al widget correcto", () => {
  const a = { id: "a", title: "A" }, b = { id: "b", title: "B" }, c = { id: "c", title: "C" };
  // el editor se abrió sobre "c" (índice 2); mientras tanto se quitó "a": c ahora está en el índice 1
  const out = applyWidgetDraft([b, c], { id: "c", title: "C2" });
  assert.deepEqual(out, [b, { id: "c", title: "C2" }]);
  void a;
});
