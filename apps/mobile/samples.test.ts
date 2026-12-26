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
