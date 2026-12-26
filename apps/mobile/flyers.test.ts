import { test } from "node:test";
import assert from "node:assert/strict";
import { extractOffer } from "../../packages/domain/flyers.ts";
import { flyerSchema, type Flyer } from "../../packages/contracts/index.ts";
import { editFlyer } from "./flyers.ts";
import { expire } from "./scans.ts";
import type { Book } from "./outbox.ts";
const record = (): Flyer => ({
  id: crypto.randomUUID(),
  hash: "a".repeat(64),
  pdf: true,
  expires: Date.now() + 86400000,
  pages: Array.from({ length: 3 }, () => ({
    job: crypto.randomUUID(),
    state: "read",
    text: ["牛乳"],
  })),
});
test("3ページ、2ページだけ失敗して再起動、再試行、削除後と別版の応答拒否", () => {
  const book: Book = { rows: [], queue: [], conflicts: [] },
    doc = record(),
    id = doc.id;
  const load = { type: "import" as const, doc, data: "pdf" };
  editFlyer(book, load);
  assert.throws(() => editFlyer(book, load));
  const result = (index: number) => ({
    type: "page" as const,
    id,
    index,
    page: { ...doc.pages[index], state: "ready" as const, offer: extractOffer(["牛乳"]) },
  });
  editFlyer(book, result(0));
  editFlyer(book, result(2));
  editFlyer(book, { type: "page", id, index: 1, page: { ...doc.pages[1], state: "failed" } });
  const restarted = flyerSchema.parse(JSON.parse(JSON.stringify(book.flyer)));
  assert.deepEqual(
    restarted.pages.map((p) => p.state),
    ["ready", "failed", "ready"],
  );
  book.flyer = restarted;
  editFlyer(book, result(1));
  assert.deepEqual(
    book.flyer.pages.map((p) => p.job),
    doc.pages.map((p) => p.job),
  );
  assert.equal(book.flyer.pages.filter((p) => p.offer).length, 3);
  assert.throws(() => editFlyer(book, result(1)));
  editFlyer(book, { type: "remove", id });
  assert.equal(book.source, undefined);
  assert.throws(() => editFlyer(book, result(1)));
  editFlyer(book, { ...load, doc: record() });
  assert.throws(() => editFlyer(book, result(1)));
  expire(book, Date.now() + 86400001);
  assert.equal(book.source, undefined);
  assert.equal(book.flyer, undefined);
  assert.throws(() => editFlyer(book, { ...load, data: "x".repeat(5600001) }));
});
test("失効した1ページの再投入と遅延上書きを止め、他ページは継続", () => {
  const book: Book = { rows: [], queue: [], conflicts: [] };
  const doc = record();
  editFlyer(book, { type: "import", doc, data: "pdf" });
  const page = { ...doc.pages[1], state: "ended" as const };
  editFlyer(book, { type: "page", index: 1, id: doc.id, page });
  for (const state of ["failed", "read", "ready"] as const)
    assert.throws(() =>
      editFlyer(book, {
        type: "page",
        index: 1,
        id: doc.id,
        page: { ...page, state, offer: extractOffer(["牛乳"]) },
      }),
    );
  editFlyer(book, {
    type: "page",
    index: 0,
    id: doc.id,
    page: { ...doc.pages[0], state: "ready", offer: extractOffer(["牛乳"]) },
  });
  assert.deepEqual(
    book.flyer?.pages.map((p) => p.state),
    ["ready", "ended", "read"],
  );
});
