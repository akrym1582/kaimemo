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

import { monthly, overlay, prices } from "./index.ts";
import { operation } from "../contracts/index.ts";
test("複数明細・容量・月境界・未確認の分離", () => {
  const change = operation.parse({
    op: crypto.randomUUID(),
    id: crypto.randomUUID(),
    base: 0,
    value: {
      kind: "purchase",
      date: "2024-02-29",
      shop: "test",
      status: "confirmed",
      lines: [
        { name: "ＭＩＬＫ", quantity: 2, unit: "ml", size: 500, yen: 400 },
        { name: "milk", quantity: 1, yen: 100 },
      ],
    },
  });
  const rows = overlay([], [change, change]);
  assert.equal(monthly(rows, "2024-02"), 500);
  assert.equal(monthly(rows, "2024-03"), 0);
  assert.deepEqual(
    prices(rows).map((l) => [l.key, l.price]),
    [
      ["milk", 40],
      ["milk", 100],
    ],
  );
  for (const status of ["draft", "cancelled"] as const)
    assert.equal(
      monthly(
        overlay(rows, [{ ...change, value: { ...change.value, status } as typeof change.value }]),
        "2024-02",
      ),
      0,
    );
  assert.equal(
    operation.safeParse({ ...change, value: { ...change.value, date: "2023-02-29" } }).success,
    false,
  );
});
