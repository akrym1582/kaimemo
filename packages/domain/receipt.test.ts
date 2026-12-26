import { test } from "node:test";
import assert from "node:assert/strict";
import { redact, interpret, calculate, imageId } from "./receipt.ts";
const example =
  "みどりマート\n2026/12/26 09:32\n牛乳 500ml 2個 400円\n値引20円\n内税8%\n洗剤1個200円\n外税10%\n合計600円";
test("マスキング、店別辞書、数量・内容量・内外税と値引き", () => {
  const text = redact(
    `${example}\n会員番号 1234\n担当者 店員\n090-0000-0000\nカード0000000000000000\n合計600円 会員`,
  );
  assert.equal(text.length, 8);
  const result = interpret(text);
  assert.equal(result.date, "2026-12-26");
  assert.equal(result.time, "09:32");
  assert.equal(result.lines[0].size, 500);
  assert.equal(result.lines[0].quantity, 2);
  assert.deepEqual(calculate(result.lines), { values: [380, 220], total: 600 });
  assert.equal(interpret(redact(example.replace("牛乳", "ミルク"))).lines[0].name, "牛乳");
  assert.equal(imageId("1".repeat(64)), imageId("1".repeat(64)));
});
test("不明・不一致・過大値引を確定せず税率別に端数配分", () => {
  const parsed = interpret(redact(example.replace("内税8%", "")));
  assert.equal(calculate(parsed.lines), null);
  const item = { ...parsed.lines[1], gross: 19, rate: "8" as const };
  assert.deepEqual(calculate([item, item]), { values: [21, 20], total: 41 });
  assert.equal(calculate([{ ...item, discount: 20 }]), null);
  assert.notEqual(calculate([item])?.total, parsed.total);
});
