import { test } from "node:test";
import assert from "node:assert/strict";
import { operation, scanSchema } from "../../packages/contracts/index.ts";
import { monthly, overlay, prices } from "../../packages/domain/index.ts";
import { samples, practiceReceipt, receiptId } from "./samples.ts";
import { confirmScan, updateScan } from "./scans.ts";
import type { Book } from "./outbox.ts";
const now = new Date("2027-01-31T16:00Z");
test("見本と練習の合計は同じ月の確定分。原本の日付を保持し再登録を拒否", () => {
  const raw = "みどりマート\n2026/12/26 09:32\n牛乳500ml2個400円\n内税8%\n合計400円";
  const book: Book = { rows: samples(now), queue: [], conflicts: [] };
  const scan = scanSchema.parse({
    raw,
    image: "fixture",
    id: receiptId,
    job: crypto.randomUUID(),
    expires: Date.now() + 86400000,
    ...practiceReceipt(raw, now),
  });
  updateScan(book, { type: "new", scan });
  assert.equal(scan.initial?.date, "2026-12-26");
  assert.equal(scan.review?.date, "2027-02-01");
  assert.equal(monthly(book.rows, "2027-02"), 306);
  assert.equal(prices(book.rows)[0].price, 39.5);
  const change = operation.parse({
    op: crypto.randomUUID(),
    id: receiptId,
    base: 0,
    value: {
      kind: "purchase",
      date: scan.review?.date,
      status: "confirmed",
      shop: "テスト",
      lines: [{ name: "牛乳", quantity: 2, yen: 400 }],
    },
  });
  confirmScan(book, change, scan.job);
  book.rows = overlay(book.rows, [change]);
  assert.equal(monthly(book.rows, "2027-02"), 706);
  assert.throws(() => updateScan(book, { type: "new", scan }));
  assert.equal(monthly(samples(now), "2027-02"), 306);
});

import { sampleConversion } from "./samples.ts";
import { allowedFlyer, extractOffer, compareOffer } from "../../packages/domain/flyers.ts";
test("期限切れかつ90日外の見本は固定の換算練習だけ。割安判定なし", () => {
  const raw =
    "みどりマート\n北の牧場\nヨーグルト\n350g\n税込148円\n1点セット\n条件なし\n掲載2026/12/01 08:00\n開始2026/12/01 09:00\n終了2027/01/31 23:59";
  const offer = extractOffer(allowedFlyer(raw, "").text);
  const then = samples(new Date("2026-12-26T12:00Z"));
  const future = "2032-05-12T12:00";
  const comparison = compareOffer(offer, then, future, 1, false, future);
  assert.equal(comparison.n, 0);
  assert.equal(comparison.eligible, false);
  assert.equal(comparison.difference, null);
  assert.equal(comparison.price, null);
  const fallback = sampleConversion(offer);
  assert.equal(fallback?.baseline, 39.5);
  assert.equal(fallback?.price.toFixed(1), "42.3");
  assert.equal(sampleConversion({ ...offer, count: 2 }), null);
  assert.equal(sampleConversion({ ...offer, unknown: true }), null);
  assert.equal(monthly(then, "2032-05"), 0);
});
