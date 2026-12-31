/// <reference types="@cloudflare/vitest-plugin/types" />
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { test } from "vitest";
import assert from "node:assert/strict";
import type { Bindings } from "./identity";
import type { NameEdit } from "@kaimemo/contracts";

test("erasing a family drops the dictionary and fences delayed reads and writes", async () => {
  const family = (env as Bindings).FAMILY_DB.getByName(crypto.randomUUID());
  const edit: NameEdit = {
    type: "learn",
    entry: {
      shop: "星空スーパー 西店",
      source: "ミルク B2",
      size: 1000,
      unit: "ml",
      display: "星の牛乳",
    },
  };
  const delayed = { generation: 0, edits: [edit] };
  assert.equal((await family.editProductDictionary(delayed)).status, "updated");
  await family.apply("synthetic", {
    op: crypto.randomUUID(),
    id: crypto.randomUUID(),
    base: 0,
    value: { kind: "item", name: "Synthetic", quantity: 1, done: false },
  });
  await family.erase();
  const tables = await runInDurableObject(family, async (instance, state) => {
    await assert.rejects(instance.editProductDictionary(delayed), /Family deleted/);
    await assert.rejects(instance.productDictionary(), /Family deleted/);
    return state.storage.sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('entries','receipts','registration','product_dictionary','erased')",
      )
      .toArray();
  });
  assert.deepEqual(tables, [{ name: "erased" }]);
});
