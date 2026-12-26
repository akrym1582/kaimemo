import { test } from "node:test";
import assert from "node:assert/strict";
import { operation } from "../../packages/contracts/index.ts";
import { interpret, redact, imageId } from "../../packages/domain/receipt.ts";
import { confirmScan, updateScan } from "./scans.ts";
import type { Book } from "./outbox.ts";
test("同一画像・遅い解析・手修正・破棄・確定の競合", () => {
  const book: Book = { rows: [], queue: [], conflicts: [] };
  const id = imageId("a".repeat(64)),
    job = crypto.randomUUID();
  const scan = { id, job, image: "", expires: Date.now() + 100, raw: "合計600円" };
  const review = interpret(redact(scan.raw));
  updateScan(book, { type: "new", scan });
  updateScan(book, { type: "discard", job });
  assert.throws(() => updateScan(book, { type: "result", job, review }));
  updateScan(book, { type: "new", scan });
  const next = crypto.randomUUID();
  updateScan(book, { type: "retry", job, next });
  assert.throws(() => updateScan(book, { type: "result", job, review }));
  updateScan(book, { type: "result", job: next, review });
  updateScan(book, { type: "edit", job: next, review: { ...review, total: 580 } });
  assert.throws(() => updateScan(book, { type: "result", job: next, review }));
  assert.equal(book.scan?.review?.total, 580);
  const op = operation.parse({
    op: crypto.randomUUID(),
    id,
    base: 0,
    value: {
      kind: "purchase",
      status: "confirmed",
      date: "2026-12-26",
      shop: "店",
      lines: [{ name: "牛乳", quantity: 1, yen: 580 }],
    },
  });
  confirmScan(book, op, next);
  book.queue.push(op);
  assert.throws(() => confirmScan(book, op, next));
  assert.throws(() => updateScan(book, { type: "new", scan }));
  assert.throws(() => updateScan(book, { type: "result", job: next, review }));
  assert.equal(book.rows.length, 0);
});
