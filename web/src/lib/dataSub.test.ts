import { test } from "node:test";
import assert from "node:assert/strict";
import { readSub, writeSub, subPanelHidden, SUB_KEY } from "./dataSub";

test("subPanelHidden: los dos paneles quedan montados y solo se oculta el inactivo (BAJO-04)", () => {
  assert.equal(subPanelHidden("boards", "boards"), false);
  assert.equal(subPanelHidden("boards", "widgets"), true);
  assert.equal(subPanelHidden("widgets", "widgets"), false);
  assert.equal(subPanelHidden("widgets", "boards"), true);
});

test("readSub por defecto y con valor", () => {
  assert.equal(readSub(undefined), "widgets");
  assert.equal(readSub({ getItem: () => null }), "widgets");
  assert.equal(readSub({ getItem: () => "boards" }), "boards");
  assert.equal(readSub({ getItem: () => "otra" }), "widgets");
  assert.equal(readSub({ getItem: () => { throw new Error("sin storage"); } }), "widgets");
});

test("writeSub no lanza si el storage falla", () => {
  const seen: [string, string][] = [];
  writeSub({ setItem: (k, v) => { seen.push([k, v]); } }, "boards");
  assert.deepEqual(seen, [[SUB_KEY, "boards"]]);
  assert.doesNotThrow(() => writeSub({ setItem: () => { throw new Error("x"); } }, "boards"));
  assert.doesNotThrow(() => writeSub(undefined, "widgets"));
});
