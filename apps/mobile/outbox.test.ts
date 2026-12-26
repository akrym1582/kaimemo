import { test } from "node:test";
import assert from "node:assert/strict";
import { drain, type Book } from "./outbox.ts";
import { operation } from "../../packages/contracts/index.ts";
const item = operation.parse({
  id: crypto.randomUUID(),
  op: crypto.randomUUID(),
  base: 0,
  value: { kind: "item", quantity: 1, name: "Milk", done: false },
});
test("返答が消失しても同じ操作IDで再起動から復旧", async () => {
  const book: Book = { rows: [], queue: [item], conflicts: [] };
  const sent: string[] = [];
  await assert.rejects(
    drain(
      book,
      async (op) => {
        sent.push(op.op);
        throw Error();
      },
      async () => assert.fail(),
      () => false,
    ),
  );
  const restored: Book = JSON.parse(JSON.stringify(book));
  await drain(
    restored,
    async (op) => {
      sent.push(op.op);
      return "accepted";
    },
    async () => {},
    () => false,
  );
  assert.deepEqual(sent, [item.op, item.op]);
  assert.equal(restored.queue.length, 0);
  assert.equal(restored.rows.length, 1);
});
test("競合と後続編集は両方保持し、無関係な追加は送信する", async () => {
  const edit = { ...item, base: 1, op: crypto.randomUUID() };
  const other = { ...item, id: crypto.randomUUID(), op: crypto.randomUUID() };
  const book: Book = { rows: [], queue: [item, edit, other], conflicts: [] };
  const sent: string[] = [];
  await drain(
    book,
    async (op) => {
      sent.push(op.op);
      return op === item ? "conflict" : "accepted";
    },
    async () => {},
    () => false,
  );
  assert.deepEqual(sent, [item.op, other.op]);
  assert.deepEqual(book.conflicts, [item, edit]);
  assert.equal(book.rows[0].id, other.id);
});
test("家族切替で新たな送信を停止し未送信を残す", async () => {
  const book: Book = { rows: [], queue: [item], conflicts: [] };
  await drain(
    book,
    async () => assert.fail(),
    async () => assert.fail(),
    () => true,
  );
  assert.deepEqual(book.queue, [item]);
});
test("再送受領後に取得不能でも既知の新版を戻さず、再起動後も再取得待ち", async () => {
  const newer = {
    id: item.id,
    version: 2,
    value: { kind: "item" as const, name: "Milk", quantity: 3, done: false },
  };
  const book: Book = { rows: [newer], queue: [item], conflicts: [] };
  let disk = "";
  await drain(
    book,
    async () => "accepted",
    async () => {
      disk = JSON.stringify(book);
    },
    () => false,
  );
  const restored: Book = JSON.parse(disk);
  assert.equal(restored.awaiting, true);
  assert.equal(restored.queue.length, 0);
  assert.deepEqual(restored.rows, [newer]);
});
