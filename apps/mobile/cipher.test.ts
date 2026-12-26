import { test } from "node:test";
import assert from "node:assert/strict";
import { unlock, StorageUnavailable } from "./cipher.ts";
test("SQLCipher 未搭載または鍵不正なら接続を閉じて保存しない", async () => {
  for (const key of ["", "x".repeat(64), "0".repeat(64)]) {
    const events: string[] = [];
    const db = {
      async execAsync(sql: string) {
        events.push(sql.split(" ")[0]);
      },
      async getFirstAsync() {
        return null;
      },
      async closeAsync() {
        events.push("closed");
      },
    };
    await assert.rejects(unlock(db, key), StorageUnavailable);
    assert.deepEqual(events, key.startsWith("0") ? ["PRAGMA", "closed"] : ["closed"]);
  }
});
import { reconcile } from "./cipher.ts";
for (const [reason, allowed] of [
  ["除名", ["A.other"]],
  ["退出", []],
  ["端末失効", []],
  ["アカウント変更", ["B.family"]],
] as const)
  test(`${reason}後に鍵、DB、索引を順に消去`, async () => {
    const steps: string[] = [];
    await reconcile(
      "A.family",
      [...allowed],
      async () => {
        steps.push("key");
      },
      async () => {
        steps.push("db");
      },
      async () => {
        steps.push("index");
      },
    );
    assert.deepEqual(steps, ["key", "db", "index"]);
  });
test("DB消去失敗時は再試行用の索引を残す", async () => {
  let cleared = false;
  await assert.rejects(
    reconcile(
      "A.family",
      [],
      async () => {},
      async () => {
        throw Error();
      },
      async () => {
        cleared = true;
      },
    ),
  );
  assert.equal(cleared, false);
});
