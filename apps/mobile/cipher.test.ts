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
