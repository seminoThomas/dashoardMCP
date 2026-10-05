import { test } from "node:test";
import assert from "node:assert/strict";
import { RunRegistry } from "./runRegistry";

test("RunRegistry: ids crecientes e isCurrent solo para el último", () => {
  const r = new RunRegistry();
  const n1 = r.start("w1");
  const n2 = r.start("w1");
  assert.equal(n1, 1);
  assert.equal(n2, 2);
  assert.equal(r.isCurrent("w1", 1), false);
  assert.equal(r.isCurrent("w1", 2), true);
  assert.equal(r.isCurrent("w2", 1), false);
  assert.equal(r.start("w2"), 1);
  assert.equal(r.isCurrent("w2", 1), true);
});
