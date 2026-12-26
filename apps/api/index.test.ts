import { test } from "vitest";
import assert from "node:assert/strict";
import { app } from "./index.ts";
import { historySchema } from "@kaimemo/contracts";
const origin = "https://127.0.0.1:8787";
test("local API contract", async () => {
  assert.deepEqual(await (await app.request(`${origin}/health`)).json(), { ok: true });
  const rows = historySchema.parse(await (await app.request(`${origin}/history`)).json());
  assert.deepEqual(
    rows.map((row) => row.per100g),
    [39.5, 14800 / 350],
  );
  assert.equal(historySchema.safeParse([{ yen: -1 }]).success, false);
});
test("reject other origins and mutation", async () => {
  for (const url of ["https://example.org", "http://127.0.0.1:8787"])
    assert.equal((await app.request(`${url}/history`)).status, 404);
  assert.equal((await app.request(`${origin}/history`, { method: "POST" })).status, 404);
});
