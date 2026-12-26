import assert from "node:assert/strict";
import { device } from "./device-client.mjs";
// A second client signs in as the same synthetic user with a separate key.
const peer = await device();
await peer.login(process.env.MANUAL_TEST === "yes" ? "B" : "sample");
const me = await peer.call("/v1/me");
const targets = me.devices.filter((d) => d.id !== me.device);
assert.equal(targets.length, 1);
await peer.call(`/v1/devices/${targets[0].id}`, "DELETE");
