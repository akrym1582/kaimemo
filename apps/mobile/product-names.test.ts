import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyNameEdits,
  nameEdits,
  receiptNameHistory,
  productNames,
  operation,
} from "../../packages/contracts/index.ts";
import {
  changePrintShop,
  findProductName,
  displayedNames,
  learnProductNames,
  reviewWithSources,
} from "./product-names.ts";
import { editBatch, verified } from "./batch.ts";
import { confirmScan, updateScan } from "./scans.ts";
import { drain, type Book } from "./outbox.ts";
import { enqueueNameEdit, saveProductNames, visibleProductNames } from "./shared-product-names.ts";

const printed = "ﾐﾙｸ B2";
const shop = "星空スーパー 東店";
const first = {
  shop,
  date: "2026-12-31",
  time: "13:02",
  total: 198,
  confidence: "要確認" as const,
  lines: [
    {
      name: printed,
      unit: "ml" as const,
      size: 500,
      quantity: 1,
      gross: 198,
      discount: 0,
      tax: "内税" as const,
      rate: "8" as const,
    },
  ],
};
const spec = { shop, source: "ミルク B2", unit: "ml" as const, size: 500 };
const corrected = {
  ...first,
  lines: [{ ...first.lines[0], name: "星の牧場牛乳", sourceName: printed, rememberAt: shop }],
};
const scan = () => ({
  id: crypto.randomUUID(),
  job: crypto.randomUUID(),
  expires: Date.now() + 3600000,
  image: "合成",
  raw: printed,
});
const book = (): Book => ({ rows: [], queue: [], conflicts: [] });
test("a single receipt learns on confirmation, preserves both labels and sends the old Worker format", () => {
  const b = book(),
    s = scan();
  updateScan(b, { type: "new", scan: s });
  updateScan(b, { type: "result", job: s.job, review: first });
  assert.equal(b.scan?.initial?.lines[0].name, printed);
  assert.equal(b.scan?.review?.lines[0].sourceName, printed);
  updateScan(b, { type: "edit", job: s.job, review: corrected });
  assert.equal(b.productNames, undefined);
  const value = verified(corrected);
  const op = operation.parse({ id: s.id, op: crypto.randomUUID(), base: 0, value });
  assert.equal(value.lines[0].name, printed);
  assert.equal(value.lines[0].name, value.receipt?.lines[0].name);
  assert.equal(value.lines[0].yen, 198);
  assert.ok(!JSON.stringify(op).includes("sourceName"));
  confirmScan(b, op, s.job);
  assert.equal(
    findProductName(productNames.parse(JSON.parse(JSON.stringify(b.productNames))), spec)?.display,
    corrected.lines[0].name,
  );
  assert.deepEqual(receiptNameHistory.parse(b.receiptNameHistory)[0].lines, [
    { index: 0, source: printed, display: "星の牧場牛乳" },
  ]);
  const history = b.receiptNameHistory?.[0];
  const own = { id: s.id, value, version: 1 };
  assert.equal(displayedNames(own, history)?.get(0)?.display, "星の牧場牛乳");
  assert.equal(displayedNames({ ...own, version: 2 }, history), undefined);
  assert.equal(displayedNames(own, undefined), undefined);
  updateScan(b, { type: "forgetProductName", row: spec });
  assert.equal(findProductName(b.productNames!, spec), undefined);
  assert.equal(b.originals?.[0].raw, printed);
  assert.equal(b.receiptNameHistory?.length, 1);
  assert.equal(book().productNames, undefined);
});
test("batch can restart before final confirmation and a rejected duplicate cannot teach a name", () => {
  const b = book(),
    s = scan();
  editBatch(b, { type: "append", scan: s });
  editBatch(b, { type: "candidate", job: s.job, review: first });
  editBatch(b, { type: "check", job: s.job, review: corrected });
  assert.equal(b.productNames, undefined);
  const restored: Book = JSON.parse(JSON.stringify(b));
  restored.rows.push({ version: 1, id: s.id, value: verified(corrected) });
  assert.throws(() => editBatch(restored, { type: "register", jobs: [s.job] }));
  assert.equal(restored.productNames, undefined);
  restored.rows = [];
  editBatch(restored, { type: "register", jobs: [s.job] });
  assert.equal(findProductName(restored.productNames!, spec)?.display, corrected.lines[0].name);
  assert.equal(restored.queue.length, 1);
});
test("exact branch and label, different numeric codes/specs and ambiguous names stay separate", () => {
  const dict = learnProductNames([], corrected);
  assert.equal(findProductName(dict, { ...spec, shop: "星空スーパー 西店" }), undefined);
  assert.equal(findProductName(dict, { ...spec, source: "ミルク B3" }), undefined);
  assert.equal(findProductName(dict, { ...spec, size: 900 })?.display, null);
  assert.equal(
    findProductName(dict, { ...spec, source: "ミルク　Ｂ２" })?.display,
    corrected.lines[0].name,
  );
  const disputed = learnProductNames(dict, {
    ...corrected,
    lines: [{ ...corrected.lines[0], name: "別の牛乳" }],
  });
  assert.equal(findProductName(disputed, spec)?.display, null);
  assert.equal(learnProductNames([], changePrintShop(corrected, "星空スーパー 西店")).length, 0);
  const applied = {
    ...corrected,
    lines: [{ ...corrected.lines[0], appliedAt: shop, rememberAt: undefined }],
  };
  assert.equal(changePrintShop(applied, "星空スーパー 西店").lines[0].name, printed);
  assert.equal(learnProductNames([], reviewWithSources(first)).length, 0);
});

test("shared edits use the generation observed at confirmation and wait for purchase acceptance", async () => {
  const d = book();
  d.familyNames = { generation: 3, entries: [] };
  const attested = { ...corrected, lines: [{ ...corrected.lines[0], rememberGeneration: 3 }] };
  const op = operation.parse({
    id: crypto.randomUUID(),
    op: crypto.randomUUID(),
    base: 0,
    value: verified(attested),
  });
  d.queue.push(op);
  saveProductNames(d, attested, op.op);
  assert.equal(d.nameEdits, undefined);
  const conflict: Book = JSON.parse(JSON.stringify(d));
  await drain(
    conflict,
    async () => "conflict",
    async () => {},
    () => false,
  );
  assert.equal(conflict.nameEdits, undefined);
  assert.deepEqual(conflict.pendingProductNames, []);
  await assert.rejects(
    drain(
      d,
      async () => {
        throw Error("offline");
      },
      async () => {},
      () => false,
    ),
  );
  assert.equal(d.nameEdits, undefined);
  assert.equal(d.pendingProductNames?.length, 1);
  await drain(
    d,
    async () => "accepted",
    async () => {},
    () => false,
  );
  const pending = JSON.parse(JSON.stringify(d.nameEdits));
  assert.deepEqual(pending, {
    generation: 3,
    edits: [
      { type: "learn", entry: { ...spec, source: printed, display: corrected.lines[0].name } },
    ],
  });
  assert.deepEqual(visibleProductNames(d, true), []);
  const learned = applyNameEdits(d.familyNames, nameEdits.parse(pending));
  assert.equal(learned.status, "updated");
  delete d.nameEdits;
  d.familyNames = learned.dictionary;
  assert.equal(visibleProductNames(d, true)[0].display, corrected.lines[0].name);
  const entry = { source: printed, shop };
  enqueueNameEdit(d, 3, { type: "forget", entry });
  assert.deepEqual(visibleProductNames(d, true), []);
  const removed = applyNameEdits(d.familyNames, d.nameEdits!);
  assert.deepEqual(removed, { status: "updated", dictionary: { generation: 4, entries: [] } });
  assert.equal(applyNameEdits(removed.dictionary, nameEdits.parse(pending)).status, "stale");
  d.familyNames = removed.dictionary;
  delete d.nameEdits;
  saveProductNames(d, attested, op.op);
  assert.equal(d.nameEdits, undefined);
  assert.equal(d.nameStatus, "stale");
});
