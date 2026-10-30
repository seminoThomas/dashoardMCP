import { test } from "node:test";
import assert from "node:assert/strict";
import { DELETED_BY_OTHER, decideSaveOutcome } from "./saveOutcome";
import type { Board, BoardInput } from "./boardTypes";

const draft = { name: "A", widgets: [] } as unknown as BoardInput;
const board = { id: "b_11111111", name: "A", version: 2, createdAt: "", updatedAt: "", widgets: [] } as unknown as Board;

test("not_found: limpia el tablero muerto, recarga la lista, cierra el editor y avisa del borrado", () => {
  const o = decideSaveOutcome({ status: "error", message: "board_not_found", code: "not_found", draft });
  assert.deepEqual(o, { ok: false, message: DELETED_BY_OTHER, clearBoard: true, reloadList: true, closeEditor: true });
  assert.equal(DELETED_BY_OTHER, "El tablero fue borrado por otra persona");
});

test("otro error: muestra su mensaje y conserva tablero y editor", () => {
  const o = decideSaveOutcome({ status: "error", message: "No se pudo guardar el tablero", draft });
  assert.deepEqual(o, { ok: false, message: "No se pudo guardar el tablero", clearBoard: false, reloadList: false, closeEditor: false });
});

test("ok: limpia el mensaje", () => {
  const o = decideSaveOutcome({ status: "ok", board });
  assert.deepEqual(o, { ok: true, message: null, clearBoard: false, reloadList: false, closeEditor: false });
});

test("conflict y stale no tocan mensaje ni tablero (los maneja el banner de conflicto)", () => {
  const c = decideSaveOutcome({ status: "conflict", conflict: { server: board, draft } });
  assert.deepEqual(c, { ok: false, message: undefined, clearBoard: false, reloadList: false, closeEditor: false });
  const s = decideSaveOutcome({ status: "stale" });
  assert.deepEqual(s, { ok: false, message: undefined, clearBoard: false, reloadList: false, closeEditor: false });
});
