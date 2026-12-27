import { test } from "node:test";
import assert from "node:assert/strict";
import { decimal } from "./number.ts";
test("全角・桁区切りと編集中の不正な数値", () => {
  for (const s of ["１２００", "1,200", "１，２００"]) assert.equal(decimal(s), 1200);
  for (const s of ["", "1,", "1,,200", "1e3", "１２.０", "1円", "-1", "1,20", "10000000"])
    assert.equal(decimal(s), null);
  assert.equal(decimal("０"), 0);
});
