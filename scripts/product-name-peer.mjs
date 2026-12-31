import assert from "node:assert/strict";
import { device } from "./device-client.mjs";
const member = await device();
await member.login("A");
const { families, device: id } = await member.call("/v1/me");
assert.equal(families.length, 1);
const path = `/v1/families/${families[0].id}/product-names`;
const dictionary = await member.call(path);
const key = { shop: "みどりマート", source: "牛乳" };
const fixture = { ...key, unit: "個", size: 1, display: "PeerMilk" };
const learn = (generation) => ({ generation, edits: [{ type: "learn", entry: fixture }] });
switch (process.argv[2]) {
  case "learn": {
    assert.deepEqual(dictionary, {
      generation: 0,
      entries: [{ ...fixture, display: "NorthMilk" }],
    });
    const removed = await member.call(path, "POST", {
      generation: 0,
      edits: [{ type: "forget", entry: key }],
    });
    assert.deepEqual(removed.dictionary, { generation: 1, entries: [] });
    assert.equal((await member.call(path, "POST", learn(1))).status, "updated");
    console.log("Second family member received Android's rule and published a replacement");
    break;
  }
  case "offline":
    assert.deepEqual(dictionary, { generation: 1, entries: [fixture] });
    console.log("Second family member still sees the rule while Android's deletion is offline");
    break;
  case "deleted":
    assert.deepEqual(dictionary, { generation: 2, entries: [] });
    assert.deepEqual(await member.call(path, "POST", learn(1)), { status: "stale", dictionary });
    console.log("Second family member sees deletion; stale offline learning cannot restore it");
    break;
  default:
    throw Error("Unexpected peer test");
}
await member.call(`/v1/devices/${id}`, "DELETE");
