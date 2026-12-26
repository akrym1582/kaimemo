import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { device, send, origin } from "./device-client.mjs";
import { monthly } from "../packages/domain/index.ts";

function query(sql) {
  return JSON.parse(
    execFileSync(
      "pnpm",
      [
        "--filter",
        "@kaimemo/api",
        "exec",
        "wrangler",
        "d1",
        "execute",
        "DB",
        "--config",
        "wrangler.manual.jsonc",
        "--local",
        "--persist-to",
        process.env.SECURITY_STATE,
        "--command",
        sql,
        "--json",
      ],
      { encoding: "utf8" },
    ),
  )[0].results;
}
const count = () =>
  query(
    "SELECT (SELECT count(*) FROM users) AS users,(SELECT count(*) FROM devices) AS devices,(SELECT count(*) FROM sessions) AS sessions",
  );
test("manual pilot: absent grants and a valid third identity persist no users/devices/sessions", async () => {
  const [a, b, c] = await Promise.all([device(), device(), device()]);
  await a.login("A", undefined, 401);
  assert.deepEqual(count(), [{ users: 0, devices: 0, sessions: 0 }]);
  query(
    execFileSync(process.execPath, ["scripts/pilot-fixtures.mjs", "pair"], { encoding: "utf8" }),
  );
  await c.login("C", undefined, 401);
  assert.deepEqual(count(), [{ users: 0, devices: 0, sessions: 0 }]);
  await a.login("A");
  await b.login("B");
  await c.login("C", undefined, 401);
  assert.deepEqual(count(), [{ users: 2, devices: 2, sessions: 2 }]);
  await send(`${origin}/history`, "GET", undefined, {}, 404);
  const { id } = await a.call("/v1/families", "POST", { name: "試験" });
  const root = `/v1/families/${id}`;
  const invite = await a.call(`${root}/invite`, "POST");
  await b.call("/v1/accept", "POST", invite);
  await b.call("/v1/accept", "POST", invite, 403);
  await b.call(`${root}/receipts`, "POST", {}, 404);
  for (const [dev, yen] of [
    [a, 1200],
    [b, 800],
  ]) {
    const op = {
      id: randomUUID(),
      op: randomUUID(),
      base: 0,
      value: {
        kind: "purchase",
        status: "confirmed",
        shop: "Store",
        date: "2026-12-26",
        lines: [{ name: "サンプル", quantity: 1, yen }],
      },
    };
    await dev.call(`${root}/operations`, "POST", op);
    await dev.call(`${root}/operations`, "POST", op);
  }
  await b.refresh();
  for (const dev of [a, b])
    assert.equal(monthly(await dev.call(`${root}/changes`), "2026-12"), 2000);
  query("DELETE FROM pilot WHERE slot=2");
  await b.call(`${root}/changes`, "GET", undefined, 401);
  await b.refresh(undefined, 401);
  await b.login("B", undefined, 401);
  await a.call(`${root}/changes`);
});
