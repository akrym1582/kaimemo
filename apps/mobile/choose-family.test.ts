import test from "node:test";
import assert from "node:assert/strict";
import { chooseFamily } from "./choose-family.ts";
test("automatic entry requires current membership, ignores stale/deleting preferences", () => {
  const a = { id: "a" },
    b = { id: "b" },
    gone = { id: "gone", deleting: 1 };
  assert.equal(chooseFamily([], a.id), undefined);
  assert.equal(chooseFamily([a, gone], gone.id), a);
  assert.equal(chooseFamily([gone], gone.id), undefined);
  assert.equal(chooseFamily([a, b], null), undefined);
  assert.equal(chooseFamily([a, b], gone.id), undefined);
  assert.equal(chooseFamily([a, b], b.id), b);
});
