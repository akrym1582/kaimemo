import assert from "node:assert/strict";
import { device } from "./device-client.mjs";
import { blank, evaluate } from "../packages/domain/deals.ts";
import { monthly } from "../packages/domain/index.ts";
const peer = await device();
await peer.login(process.env.MANUAL_TEST === "yes" ? "B" : "sample");
const { families, device: current } = await peer.call("/v1/me");
assert.equal(families.length, 1);
const root = `/v1/families/${families[0].id}`;
const date = new Date(Date.now() + 32400000).toISOString().slice(0, 10);
if (process.argv[2] === "seed") {
  const member = await device();
  await member.login(
    "A",
    undefined,
    200,
    process.env.MANUAL_TEST === "yes" ? undefined : "register-v1",
  );
  await member.call("/v1/accept", "POST", await peer.call(`${root}/invite`, "POST"));
  const change = {
    id: crypto.randomUUID(),
    op: crypto.randomUUID(),
    base: 0,
    value: {
      kind: "purchase",
      date,
      shop: "Store A",
      status: "confirmed",
      lines: [{ name: "Tea", quantity: 2, yen: 1200 }],
    },
  };
  for (let i = 0; i < 2; i++) await member.call(`${root}/operations`, "POST", change);
}
if (process.argv[2] === "deals-history") {
  // All prior receipts fall in the 90-day window, outside this month's spend.
  for (let i = 0; i < 5; i++) {
    const line = {
      name: "FreshMilk",
      unit: "ml",
      size: 1000,
      quantity: 1,
      yen: i === 0 ? 150 : 220,
    };
    const lines = [
      { ...line, name: "北の紅茶", yen: 220 },
      ...Array(i === 0 ? 3 : i < 3 ? 1 : 0).fill(line),
    ];
    await peer.call(root + "/operations", "POST", {
      id: crypto.randomUUID(),
      op: crypto.randomUUID(),
      base: 0,
      value: {
        kind: "purchase",
        date: new Date(Date.now() + 32400000 - (35 + i) * 86400000).toISOString().slice(0, 10),
        status: "confirmed",
        shop: "青空店",
        lines,
      },
    });
  }
}
const rows = await peer.call(`${root}/changes`);
if (process.env.MANUAL_TEST === "yes" && process.argv[2] === "check") {
  const member = await device();
  await member.login("A");
  const remote = await member.call(`${root}/changes`);
  assert.deepEqual(remote, rows);
  assert.ok(
    remote.some(
      (r) =>
        r.value.kind === "item" &&
        r.value.name === "Bread" &&
        r.value.done &&
        r.value.quantity === 2,
    ),
  );
  console.log("A sees B's purchase and completed list");
}
if (process.argv[2] === "deals") {
  assert.equal(
    rows.filter(
      (r) => r.value.kind === "item" && r.value.name === "FreshMilk" && r.value.quantity === 1,
    ).length,
    1,
  );
  assert.doesNotMatch(JSON.stringify(rows), /base64|listings|flyer|原稿/);
  console.log("One FreshMilk item and no flyer data synchronized");
}
const total = monthly(rows, date.slice(0, 7));
if (process.argv[2] === "receipt") {
  const saved = rows.filter((r) => r.value.receipt);
  assert.equal(saved.length, 1);
  const { receipt, lines, shop } = saved[0].value;
  assert.equal(shop, "EditedShop");
  assert.equal(saved[0].version, 2);
  assert.deepEqual(
    receipt.lines.map((l) => [l.rate, l.discount]),
    [
      ["8", 20],
      ["10", 0],
    ],
  );
  assert.equal(receipt.total, 600);
  assert.deepEqual(
    lines.map((l) => l.yen),
    [380, 220],
  );
  console.log("Confirmed one corrected receipt: 380 + 220 = 600");
  const prior = new Date(Date.now() - 31 * 86400000).toISOString().slice(0, 10);
  for (let i = 0; i < 3; i++)
    await peer.call(`${root}/operations`, "POST", {
      id: crypto.randomUUID(),
      op: crypto.randomUUID(),
      base: 0,
      value: {
        kind: "purchase",
        date: prior,
        shop: "みどりマート",
        status: "confirmed",
        lines: [
          { name: "ヨーグルト", size: 400, unit: "g", quantity: 1, yen: 158 },
          { name: "食パン", size: 1, unit: "個", quantity: 1, yen: 219 },
          { name: "たまご", size: 10, unit: "個", quantity: 1, yen: 238 + i * 10 },
        ],
      },
    });
} else if (process.argv[2] === "batch") {
  const saved = rows.filter((r) => r.value.receipt);
  assert.equal(saved.length, 3);
  assert.deepEqual(saved.map((r) => r.value.receipt.time).sort(), ["09:32", "11:32", "12:32"]);
  assert.ok(saved.every((r) => r.value.receipt.total === 600));
  for (const row of saved) {
    assert.equal(row.value.receipt.lines[0].discount, 20);
    assert.deepEqual(
      row.value.lines.map((l) => l.yen),
      [380, 220],
    );
  }
  console.log("Three independent receipts including both selected photos");
} else if (["first", "remaining"].includes(process.argv[2])) {
  const done = process.argv[2] === "remaining";
  const saved = rows.filter((r) => r.value.receipt);
  assert.equal(saved.length, done ? 5 : 4);
  assert.equal(saved.filter((r) => r.value.receipt.time === "15:32").length, 1);
  assert.equal(saved.filter((r) => r.value.shop === "FinalShop").length, done ? 1 : 0);
  assert.ok(
    saved.every((r) => r.value.receipt.total === 600 && r.value.receipt.lines[0].discount === 20),
  );
  assert.doesNotMatch(JSON.stringify(saved), /DraftShop|会員番号|initial|corrected|image|raw/);
  console.log(
    "Split registration",
    saved.length,
    "confirmed receipts. Corrected time appears once.",
  );
} else if (process.argv[2] === "vision") {
  const saved = rows.filter((r) => r.value.receipt);
  assert.equal(saved.length, 6);
  const vision = saved.filter((r) => r.value.shop === "VisionShop");
  assert.equal(vision.length, 1);
  assert.equal(vision[0].value.receipt.time, "16:32");
  assert.equal(vision[0].value.receipt.total, 600);
  assert.doesNotMatch(
    JSON.stringify(saved),
    /会員番号|initial|corrected|image|raw|vision|data:|base64/,
  );
  console.log("One edited image candidate. No image, original text or draft synchronized.");
} else if (["product-name", "applied-name"].includes(process.argv[2])) {
  const applied = process.argv[2] === "applied-name";
  const member = await device();
  await member.login("A");
  const saved = await member.call(`${root}/changes`);
  assert.deepEqual(saved, rows);
  const receipts = rows.filter((r) => r.value.receipt);
  assert.equal(receipts.length, applied ? 8 : 7);
  const originals = receipts.filter((r) => ["2026-11-02", "2026-11-21"].includes(r.value.date));
  assert.deepEqual(
    originals
      .map(({ value }) => [value.lines[0].name, value.lines[0].yen, value.receipt.total])
      .sort(),
    applied
      ? [
          ["牛乳", 240, 240],
          ["牛乳", 320, 320],
        ]
      : [["牛乳", 240, 240]],
  );
  assert.doesNotMatch(
    JSON.stringify(saved),
    /NorthMilk|PeerMilk|rememberAt|appliedAt|sourceName|receiptNameHistory|productNames/,
  );
  const offer = {
    ...blank,
    shop: "青空店",
    name: "NorthMilk",
    size: 1,
    unit: "個",
    yen: 190,
    verified: true,
    weekday: "毎日",
    start: "2026-11-20T00:00",
    end: "2026-11-25T23:59",
    tax: "税込",
    member: "制限なし",
    terms: "条件なし",
  };
  const at = "2026-11-22T10:00";
  // Two actual references plus the receipt. An alias join would create a third reference.
  const references = [180, 220].map((yen) => ({
    id: crypto.randomUUID(),
    version: 1,
    value: {
      kind: "purchase",
      shop: "青空店",
      date: "2026-11-10",
      status: "confirmed",
      lines: [{ name: "NorthMilk", size: 1, unit: "個", quantity: 1, yen }],
    },
  }));
  for (const view of [rows, saved]) {
    const result = evaluate(offer, [...view, ...references], at, at, 1, true, true);
    assert.equal(result.frequency, 2);
    assert.equal(result.difference, null);
  }
  console.log(
    "Both clients see original identity, no dictionary fields, and no alias-created saving",
  );
  const { device: memberId } = await member.call("/v1/me");
  await member.call(`/v1/devices/${memberId}`, "DELETE");
} else if (process.argv[2] === "flyer") {
  assert.equal(
    rows.filter(
      (r) => r.value.kind === "item" && r.value.name === "ヨーグルト" && r.value.quantity === 1,
    ).length,
    1,
  );
  assert.equal(total, date.startsWith("2026-12") ? 2600 : 2000);
  console.log("Shared list verified; no flyer spend");
} else assert.equal(total, process.argv[2] === "seed" ? 1200 : 2000);
console.log("Server monthly total", total);
await peer.call(`/v1/devices/${current}`, "DELETE");
