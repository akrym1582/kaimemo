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

import { savedClipping } from "../contracts/index.ts";
import { printedMoney } from "./deals.ts";
test("keep the exact gross decimal and net separately; never extract the fractional tail", () => {
  for (const price of [
    "税抜178円\n（税込192.24円）",
    "税別１７８円（税込１９２．２４円）",
    "本体178円\n税込み192.24円",
  ]) {
    const entries = hints("架空店\n白桃ゼリー\n300g\n" + price, "");
    assert.equal(entries.length, 1);
    const offer = savedClipping.parse(JSON.parse(JSON.stringify(entries[0])));
    assert.deepEqual(
      [offer.name, offer.size, offer.printedNet, offer.printedGross, offer.tax, offer.yen],
      ["白桃ゼリー", 300, "178", "192.24", "税込", 0],
    );
    assert.equal(valid({ ...item, ...offer, verified: true }), false);
    assert.equal(
      evaluate(
        { ...item, printedGross: offer.printedGross, yen: offer.yen },
        rows,
        now,
        now,
        1,
        true,
      ).difference,
      null,
    );
  }
  assert.equal(hints("税込1,200.40円", "")[0].printedGross, "1200.40");
  for (const value of [
    "税込1,23円",
    "税込190.123円",
    "税込1,200.40円より",
    "1000円以上",
    "1000円以上で税込80円",
  ])
    assert.deepEqual(hints(value, ""), []);
  assert.equal(printedMoney("１，２３４．５０"), "1234.50");
  assert.equal(hints("豆乳\n1L\n税抜168円", "")[0].tax, "税別");
});
test("column and distance bound nearby labels; day hints are never confirmed periods", () => {
  const a = hints(
    "火曜限定\n金曜限定\n桃\n梨\n200g\n300g\n税込205円\n税込310円",
    "1,1,4,4,8,8,12,12",
    Array(4).fill("50:400,520:960").join(","),
  );
  assert.deepEqual(
    a.map((o) => [o.name, o.dateLabel, o.size, o.start, o.verified]),
    [
      ["桃", "火曜限定", 200, "", false],
      ["梨", "金曜限定", 300, "", false],
    ],
  );
  assert.equal(hints("遠い品\n税込250円", "2,90", "50:500,50:500")[0].name, "");
});
test("packs, bulk rates and discounts cannot be counted as verified single units", () => {
  for (const line of ["100gあたり税抜185円", "2点で350円", "5個入り\n税込360円"]) {
    const [o] = hints("試験品\n" + line, "");
    assert.ok(o.terms.startsWith("要確認"));
    assert.equal(valid({ ...item, terms: o.terms }), false);
    if (line.startsWith("2点")) assert.equal(o.count, 2);
    if (line.startsWith("100g")) assert.equal(o.size, 100);
  }
  assert.equal(
    evaluate({ ...item, minSpend: 1000, terms: "クーポン提示" }, rows, now, now, 1, true, true)
      .difference,
    null,
  );
});
test("recover adjacent heading and product across short gaps but never certify a coupon", () => {
  const [o] = hints(
    "水曜限定\n白桃ゼリー\n300g\n税抜178円\n税込192.24円",
    "4,13,22,31,40",
    "70:440,70:490,70:250,70:450,70:510",
  );
  assert.deepEqual(
    [o.name, o.dateLabel, o.size, o.printedGross],
    ["白桃ゼリー", "水曜限定", 300, "192.24"],
  );
  const [c] = hints(
    "パン\n2点で350円\nクーポン\n1500円以上",
    "50,60,68,75",
    "450:800,450:800,450:700,450:850",
  );
  assert.equal(c.coupon, true);
  assert.equal(valid({ ...item, coupon: c.coupon, terms: "条件なし" }), false);
});
test("interleaved ML Kit rows keep the pack, set and coupon in their own column", () => {
  // Observed reading order; approximate bounds from the synthetic 800×1100 page.
  const raw =
    "金曜限定\n木曜限定\n星のパン\n赤い果実\n100gあたり\n5個入り\n税抜185円\n2点で350円\nクーポン\n会員限定\n2パックまで\n1500円以上";
  const y = "53,53,60,60,66,66,73,73,80,80,87,87";
  const x =
    "514:695,38:221,514:695,38:221,38:256,514:673,38:261,514:755,514:695,38:221,38:299,514:780";
  const [fruit, bread] = hints(raw, y, x);
  assert.deepEqual(
    [fruit.name, fruit.size, fruit.unit, fruit.coupon],
    ["赤い果実", 100, "g", undefined],
  );
  assert.deepEqual(
    [bread.name, bread.dateLabel, bread.size, bread.unit, bread.count, bread.yen, bread.coupon],
    ["星のパン", "金曜限定", 5, "個", 2, 350, true],
  );
  assert.equal(bread.terms, "要確認 ・ 5個入り ・ 2点で350円");
  assert.equal(valid({ ...item, coupon: bread.coupon, terms: "条件なし" }), false);
  assert.equal(
    hints(raw, y, x.replace("514:695,38:221,38:256", "38:221,38:221,38:256"))[1].name,
    "",
  );
  assert.equal(hints("5個入り\n2点で350円", "")[0].name, "");
});
