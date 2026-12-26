import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedFlyer, compareOffer, extractOffer } from "./flyers.ts";
import type { Row } from "../contracts/index.ts";
const stamp = "2026-12-26T13:00";
const text =
  "みどりマート\n北の牧場\nヨーグルト\n350g\n税込148円\n1点セット\n掲載2026/12/25 09:00\n開始2026/12/2600:00\n終了2026/12/2723:59\n条件なし";
const ad = extractOffer(allowedFlyer(text, "10,20,30").text);
function history(name: string, size: number, unit: "個" | "g", ...values: number[]): Row[] {
  return values.map((yen) => ({
    id: crypto.randomUUID(),
    version: 1,
    value: {
      kind: "purchase",
      status: "confirmed",
      shop: "店",
      date: "2026-12-15",
      lines: [{ name, quantity: 1, unit, size, yen }],
    },
  }));
}
test("400g 158円と350g 148円を丸める前に比較し、容量違いを明示", () => {
  const v = compareOffer(ad, history("ﾖｰｸﾞﾙﾄ", 400, "g", 158), stamp, 1, false, stamp);
  assert.equal(v.median, 39.5);
  assert.equal(v.price?.toFixed(1), "42.3");
  assert.ok(v.otherSize && (v.difference ?? 0) < 0);
  for (const rows of [
    history("ヨーグルト", 1, "個", 158),
    history("ヨーグルト", 400, "g", 0),
    history("乳飲料", 400, "g", 158),
    [],
  ])
    assert.equal(compareOffer(ad, rows, stamp, 1, true, stamp).difference, null);
});
test("セットは指定数だけ、会員・併買条件と期限を確認", () => {
  const pair = { ...ad, size: 1, unit: "個" as const, name: "食パン", yen: 350, count: 2 };
  const rows = history("食パン", 1, "個", 219);
  assert.equal(compareOffer(pair, rows, stamp, 1, true, stamp).difference, null);
  assert.equal(compareOffer(pair, rows, stamp, 2, true, stamp).difference, 88);
  for (const conditions of [["会員限定"], ["食パン購入必須"]])
    assert.equal(
      compareOffer({ ...pair, conditions }, rows, stamp, 2, false, stamp).difference,
      null,
    );
  const eggs = {
    ...pair,
    count: 1,
    size: 10,
    name: "たまご",
    yen: 198,
    conditions: ["土曜限定", "ほかに1000円以上", "1点まで"],
  };
  const receipts = history("たまご", 10, "個", 248, 238, 258);
  const sat = compareOffer(eggs, receipts, stamp, 1, true, stamp);
  assert.equal(Math.round(sat.difference ?? 0), 50);
  assert.equal(compareOffer(eggs, receipts, stamp, 1, false, stamp).difference, null);
  assert.equal(compareOffer(eggs, receipts, "2026-12-27T12:00", 1, true, stamp).eligible, false);
  assert.equal(compareOffer(eggs, receipts, stamp, 1, true, "2027-01-01T00:00").difference, null);
});
test("個人情報・未知の条件を送らず位置と要確認を残す", () => {
  const v = allowedFlyer(`${text}\n会員番号123456\n条件不鮮明`, "1,2,31");
  assert.equal(v.position, 31);
  assert.ok(!v.text.join().includes("123456"));
  assert.ok(extractOffer(v.text).unknown);
});
test("掲載前・時刻欠落・条件不明・無効日付では割安を断定しない", () => {
  const rows = history("ヨーグルト", 400, "g", 220, 220, 220);
  assert.ok(compareOffer(ad, rows, stamp, 1, false, stamp).reference);
  for (const modified of [
    text.replace("2026/12/25 09:00", "2026/12/26 14:00"),
    text.replace("23:59", ""),
    text.replace("条件なし", "不明"),
    text.replace("2026/12/25", "2026/02/31"),
  ]) {
    const x = extractOffer(allowedFlyer(modified, "").text);
    assert.equal(compareOffer(x, rows, stamp, 1, true, stamp).difference, null);
  }
});
