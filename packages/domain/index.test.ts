import { test } from "node:test";
import assert from "node:assert/strict";
import { per100g, tokyoMonth, setSaving } from "./index.ts";
test("小さい袋のほうが割高", () => {
  assert.equal(per100g(158, 400), 39.5);
  assert.equal(per100g(148, 350)?.toFixed(1), "42.3");
  assert.ok(Number(per100g(148, 350)) > Number(per100g(158, 400)));
});
test("容量不明は比較しない", () => {
  for (const g of [null, 0, -1, NaN, Infinity]) assert.equal(per100g(100, g), null);
});
test("日本時間の年越し", () => {
  assert.equal(tokyoMonth(new Date("2025-12-31T14:59:59Z")), "2025-12");
  assert.equal(tokyoMonth(new Date("2025-12-31T15:00:00Z")), "2026-01");
});
test("セット価格を単品に使わない", () => {
  assert.equal(setSaving(219, 350, 2, 1), null);
  assert.equal(setSaving(219, 350, 2, 2), 88);
});
