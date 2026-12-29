import { test } from "node:test";
import assert from "node:assert/strict";
import { blank, evaluate, hints, valid } from "./deals.ts";
import type { Row, Listing } from "../contracts/index.ts";
const now = "2026-12-29T12:00";
const item: Listing = {
  ...blank,
  shop: "青空店",
  name: "ヨーグルト",
  size: 400,
  unit: "g",
  yen: 140,
  verified: true,
  weekday: "火",
  start: "2026-12-29T09:00",
  end: "2026-12-29T20:00",
  tax: "税込",
  member: "制限なし",
  terms: "条件なし",
};
const rows: Row[] = [200, 158, 120].map((yen, i) => ({
  id: String(i),
  version: 1,
  value: {
    kind: "purchase",
    date: "2026-12-01",
    status: "confirmed",
    shop: "店",
    lines: [{ name: " ﾖｰｸﾞﾙﾄ ", size: 400, quantity: 1, unit: "g", yen }],
  },
}));
test("confirmed conditions and 90-day median, no false bargain", () => {
  const check = (patch: Partial<Listing>, q = 1) =>
    evaluate({ ...item, ...patch }, rows, now, now, q, true, true);
  assert.equal(check({}).difference, 18);
  assert.equal(check({}).median, 39.5);
  assert.equal(check({}).min, 30);
  assert.equal(check({ size: 350, yen: 148 }).price?.toFixed(1), "42.3");
  assert.equal(evaluate(item, rows, now).difference, null);
  for (const patch of [
    { unit: "ml" },
    { weekday: "水" },
    { tax: "税別" },
    { name: "ヨーグルトB" },
    { size: 350 },
    { verified: false },
    { terms: "" },
    { count: 2 },
    { end: "2026-12-29T11:59" },
    { start: "2026-12-29T12:01" },
  ] as Partial<Listing>[])
    assert.equal(check(patch).difference, null);
  assert.equal(check({ count: 2, yen: 250 }, 2).difference, 66);
  assert.equal(valid({ ...item, start: "2026-02-30T10:00" }), false);
  assert.equal(evaluate(item, [rows[0], rows[0], rows[0]], now, now, 1, true).frequency, 1);
  assert.equal(evaluate(item, rows, "2027-03-01T00:00").frequency, 0);
});
test("several printed prices, size and tax stay unverified", () => {
  const list = hints(
    "青空店\n牛乳１L税込２１０円\n豆腐\n３００g\n税別１２８円\n1000円以上",
    "0,15,20,25,45",
  );
  assert.deepEqual(
    list.map((o) => [o.name, o.size, o.unit, o.yen, o.tax, o.verified, o.position]),
    [
      ["牛乳", 1000, "ml", 210, "税込", false, 15],
      ["豆腐", 300, "g", 128, "税別", false, 45],
    ],
  );
});
test("name aliases must be chosen, membership and maximum quantities constrain eligibility", () => {
  const o = { ...item, name: "果実ヨーグルト" };
  assert.equal(evaluate(o, rows, now).frequency, 0);
  assert.equal(
    evaluate({ ...o, historyName: "ヨーグルト" }, rows, now, now, 1, true).difference,
    18,
  );
  assert.equal(
    evaluate({ ...o, historyName: "ヨーグルト", member: "?" }, rows, now, now, 1, true).difference,
    null,
  );
  assert.equal(valid({ ...item, maxCount: 1, count: 2 }), false);
  assert.equal(valid({ ...item, terms: "条件不明" }), false);
});
import { savingsFirst } from "./deals.ts";
const milk: Listing = { ...item, name: "牛乳", unit: "ml", size: 1000, yen: 198 };
function invoice(id: string, ...lines: number[][]): Row {
  return {
    id,
    version: 1,
    value: {
      kind: "purchase",
      date: "2026-12-26",
      status: "confirmed",
      shop: "青空店",
      lines: lines.map(([yen, quantity]) => ({
        name: "牛乳",
        size: 1000,
        quantity,
        unit: "ml",
        yen,
      })),
    },
  };
}
test("per-checkout median and minimum are invariant to splitting, including mixed prices", () => {
  const rest = [invoice("B", [220, 1]), invoice("C", [220, 1])];
  const run = (a: Row) => evaluate(milk, [a, ...rest], now, now, 1, true);
  const grouped = run(invoice("A", [450, 3]));
  assert.deepEqual(grouped, run(invoice("A", [150, 1], [150, 1], [150, 1])));
  assert.deepEqual(grouped, run(invoice("A", [120, 1], [330, 2])));
  assert.equal(grouped.frequency, 3);
  assert.equal(grouped.median, 22);
  assert.equal(grouped.min, 15);
  assert.equal(grouped.difference, 22);
});
test("verified positive savings precede frequent expensive, unverified, expired and ineligible items", () => {
  const data = Array.from({ length: 12 }, (_, i) => invoice(String(i), [220, 1]));
  const result = (yen: number, n: number, confirmed = true, patch: Partial<Listing> = {}) =>
    evaluate({ ...milk, yen, ...patch }, data.slice(0, n), now, now, 1, confirmed);
  const best = result(198, 3),
    frequent = result(210, 12),
    tie = result(198, 4),
    high = result(260, 12),
    unknown = result(100, 10, false),
    expired = result(80, 12, true, { end: "2026-12-29T11:50" }),
    reference = result(20, 2);
  assert.deepEqual([high, unknown, expired, reference, frequent, best, tie].sort(savingsFirst), [
    tie,
    best,
    frequent,
    unknown,
    reference,
    high,
    expired,
  ]);
});
test("qualifying spend must already be planned; no upsell counted as savings", () => {
  for (const patch of [
    { minSpend: 1200 },
    { terms: "食パン購入必須" },
    { member: "会員限定" as const },
    { count: 2 },
  ]) {
    const o = { ...item, ...patch };
    for (const planned of [false, undefined]) {
      const r = evaluate(o, rows, now, now, o.count, true, planned);
      assert.equal(r.difference, null);
      assert.equal(r.tier, evaluate(o, rows, now, now, o.count, false).tier);
      assert.notEqual(r.tier, 0);
    }
    assert.equal(evaluate(o, rows, now, now, o.count, true, true).tier, 0);
  }
});
