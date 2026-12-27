import { test } from "node:test";
import assert from "node:assert/strict";
import { operation } from "../../packages/contracts/index.ts";
import { interpret, redact, imageId } from "../../packages/domain/receipt.ts";
import { expire, confirmScan, updateScan } from "./scans.ts";
import type { Book } from "./outbox.ts";
test("同一画像・遅い解析・手修正・破棄・確定の競合", () => {
  const book: Book = { rows: [], queue: [], conflicts: [] };
  const id = imageId("a".repeat(64)),
    job = crypto.randomUUID();
  const scan = { id, job, image: "", expires: Date.now() + 10000, raw: "合計600円" };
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
test("原本は端末スコープに10件まで、初回候補を保持し削除と期限切れは確定値に影響しない", () => {
  const book: Book = { rows: [], queue: [], conflicts: [] };
  for (let n = 0; n < 11; n++) {
    const id = crypto.randomUUID(),
      job = crypto.randomUUID();
    const scan = { id, job, expires: 100 + n, image: "image-data", raw: "合計600円" };
    updateScan(book, { type: "new", scan });
    const review = interpret(redact(scan.raw));
    updateScan(book, { type: "result", job, review });
    updateScan(book, { type: "edit", job, review: { ...review, total: 580 } });
    const op = operation.parse({
      id,
      op: crypto.randomUUID(),
      base: 0,
      value: {
        kind: "purchase",
        status: "confirmed",
        date: "2026-01-01",
        shop: "店",
        lines: [{ name: "牛乳", quantity: 1, yen: 580 }],
      },
    });
    confirmScan(book, op, job);
    book.queue.push(op);
  }
  assert.deepEqual(
    book.originals?.map((o) => o.expires),
    Array.from({ length: 10 }, (_, i) => 110 - i),
  );
  assert.equal(book.originals?.[0].initial?.total, 600);
  assert.ok(!JSON.stringify(book.queue).includes("image-data"));
  updateScan(book, { type: "erase", id: book.queue[2].id });
  expire(book, 109);
  assert.equal(book.originals?.length, 1);
  expire(book, 110);
  assert.equal(book.originals?.length, 0);
  assert.equal(book.queue.length, 11);
});

test("加工画像の端末 OCR を原本と分け、再読込後に訂正しても原文を残す", () => {
  for (const many of [true, false]) {
    const book: Book = { rows: [], queue: [], conflicts: [] };
    const job = crypto.randomUUID(),
      next = crypto.randomUUID();
    const scan = {
      job,
      id: crypto.randomUUID(),
      expires: Date.now() + 10000,
      image: "synthetic",
      raw: "",
      vision: true,
    };
    updateScan(
      book,
      many ? { type: "batch", edit: { type: "append", scan } } : { type: "new", scan },
    );
    const read = (job: string, next: string, preparedText?: string, corrected?: string) => {
      const fields = { job, next, preparedText, corrected };
      updateScan(
        book,
        many
          ? { type: "batch", edit: { type: "replace", ...fields } }
          : { type: "retry", ...fields },
      );
    };
    read(job, next, "合計600円");
    assert.throws(() => read(job, crypto.randomUUID(), "stale"));
    assert.throws(() => read(next, crypto.randomUUID(), "overwrite"));
    read(next, crypto.randomUUID(), undefined, "合計700円");
    const saved = JSON.parse(JSON.stringify(many ? book.batch?.[0] : book.scan));
    assert.equal(saved.image, "synthetic");
    assert.equal(saved.raw, "合計600円");
    assert.equal(saved.corrected, "合計700円");
    assert.equal(saved.vision, false);
  }
});
