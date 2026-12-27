import { test } from "node:test";
import assert from "node:assert/strict";
import { editBatch, verified } from "./batch.ts";
import { expire } from "./scans.ts";
import { drain, type Book } from "./outbox.ts";
import { interpret, monthly } from "../../packages/domain/index.ts";

function setup() {
  const b: Book = { rows: [], queue: [], conflicts: [] };
  function add() {
    const scan = {
      id: crypto.randomUUID(),
      job: crypto.randomUUID(),
      expires: 50,
      raw: "private",
      image: "private",
    };
    editBatch(b, { type: "append", scan });
    return scan;
  }
  return { b, add };
}
const review = interpret([
  "みどりマート",
  "2026/12/26 09:32",
  "牛乳500ml2個400円",
  "値引20円",
  "内税8%",
  "洗剤1個200円",
  "外税10%",
  "合計600円",
]);
test("上限・同一画像・期限・取消・古い応答", () => {
  const { b, add } = setup();
  const scan = add();
  assert.throws(() =>
    editBatch(b, { type: "append", scan: { ...scan, job: crypto.randomUUID() } }),
  );
  for (let i = 1; i < 10; i++) add();
  assert.throws(add);
  editBatch(b, { type: "cancelDraft", job: scan.job });
  assert.throws(() => editBatch(b, { type: "candidate", job: scan.job, review }));
  assert.equal(expire(b, 50), true);
  assert.equal(b.batch?.length, 0);
});
test("再起動後は失敗分だけ再試行。確認済みだけ確定し応答消失後も同一 ID", async () => {
  const { b, add } = setup();
  const a = add(),
    c = add(),
    d = add();
  editBatch(b, { type: "candidate", job: a.job, review });
  editBatch(b, { type: "failed", job: c.job });
  const book: Book = structuredClone(b);
  assert.deepEqual(
    book.batch?.map((d) => d.state),
    ["review", "failed", "waiting"],
  );
  const next = crypto.randomUUID();
  editBatch(book, { type: "replace", job: c.job, next });
  assert.throws(() => editBatch(book, { type: "candidate", job: c.job, review }));
  editBatch(book, { type: "candidate", job: next, review });
  assert.throws(() => editBatch(book, { type: "register", jobs: [a.job] }));
  for (const job of [a.job, next]) editBatch(book, { type: "check", job, review });
  assert.throws(() => editBatch(book, { type: "register", jobs: [a.job, next] }), /duplicate/);
  assert.equal(book.queue.length, 0);
  editBatch(book, { type: "check", job: next, review: { ...review, time: "11:32" } });
  editBatch(book, { type: "register", jobs: [a.job, next] });
  assert.deepEqual(
    book.batch?.map((d) => d.job),
    [d.job],
  );
  assert.throws(() => editBatch(book, { type: "register", jobs: [a.job, next] }));
  assert.ok(!JSON.stringify(book.queue).includes("private"));
  const ops: string[] = [];
  await assert.rejects(
    drain(
      book,
      async (op) => {
        ops.push(op.op);
        throw Error("offline");
      },
      async () => {},
      () => false,
    ),
  );
  await drain(
    book,
    async (op) => {
      ops.push(op.op);
      return "accepted";
    },
    async () => {},
    () => false,
  );
  assert.deepEqual(ops, [a.job, a.job, next]);
  assert.equal(monthly(book.rows, "2026-12"), 1200);
  assert.throws(() => editBatch(book, { type: "append", scan: a }));
});
test("税・値引・合計・日時の不一致は登録しない", () => {
  assert.deepEqual(
    verified(review).lines.map((l) => l.yen),
    [380, 220],
  );
  for (const patch of [{ total: 601 }, { date: "2026-02-29" }, { time: "24:00" }])
    assert.throws(() => verified({ ...review, ...patch }));
});
