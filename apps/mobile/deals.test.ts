import { test } from "node:test";
import assert from "node:assert/strict";
import { editFlyer } from "./flyers.ts";
import type { Book } from "./outbox.ts";
import { blank } from "../../packages/domain/deals.ts";
import { expire } from "./scans.ts";
test("flyer pages survive restart independently; lost response, delayed result or removal cannot send twice or overwrite corrections", () => {
  const book: Book = { rows: [], queue: [], conflicts: [] };
  const id = crypto.randomUUID();
  editFlyer(book, {
    type: "import",
    doc: {
      id,
      expires: Date.now() + 60000,
      hash: "a".repeat(64),
      pdf: true,
      pages: [0, 1, 2].map(() => ({ job: crypto.randomUUID(), state: "pending" })),
    },
    data: "fixture",
  });
  const edit = {
    type: "listings",
    id,
    index: 0,
    revision: 0,
    entries: [
      { ...blank, name: "牛乳" },
      { ...blank, name: "牛肉" },
    ],
  } as const;
  const action = { ...edit, entries: [...edit.entries] };
  editFlyer(book, action);
  editFlyer(book, { ...action, index: 1, sent: true });
  const reopened: Book = JSON.parse(JSON.stringify(book));
  assert.throws(() => editFlyer(reopened, { ...action, id: crypto.randomUUID() }));
  assert.throws(() => editFlyer(reopened, { ...action, index: 1, revision: 1, sent: true }));
  editFlyer(reopened, {
    ...action,
    index: 1,
    revision: 1,
    entries: [{ ...blank, name: "食パン" }],
  });
  assert.throws(() => editFlyer(reopened, { ...action, index: 1, revision: 1 }));
  assert.deepEqual(reopened.flyer?.pages[0].listings, action.entries);
  assert.equal(reopened.flyer?.pages[1].listings?.[0].name, "食パン");
  assert.equal(reopened.flyer?.pages[2].listings, undefined);
  assert.equal(expire(reopened, Date.now() + 61000), true);
  assert.equal(reopened.source, undefined);
  assert.throws(() => editFlyer(reopened, action));
});
test("large PDFs alone have the new local source allowance", () => {
  const data = "a".repeat(10385460);
  const doc = {
    id: crypto.randomUUID(),
    hash: "a".repeat(64),
    pdf: true,
    expires: Date.now() + 60000,
    pages: [{ job: crypto.randomUUID(), state: "pending" as const }],
  };
  const fresh = (): Book => ({ rows: [], queue: [], conflicts: [] });
  const b = fresh();
  editFlyer(b, { type: "import", isolatedPdf: true, doc, data });
  assert.equal(b.source?.length, data.length);
  assert.throws(() =>
    editFlyer(fresh(), { type: "import", isolatedPdf: true, doc: { ...doc, pdf: false }, data }),
  );
  assert.throws(() =>
    editFlyer(fresh(), { type: "import", isolatedPdf: true, doc, data: "a".repeat(11184816) }),
  );
});
