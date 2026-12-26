import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { device, send, origin } from "./device-client.mjs";
test("Google ID signature, audience, issuer, lifetime and one-use nonce", async () => {
  const a = await device();
  for (const fault of ["signature", "issuer", "audience", "iat", "expiration", "nonce"])
    await a.login("A", fault, 401);
  await send(`${origin}/auth/challenge`, "POST", undefined, {}, 401);
  const thief = await device();
  const challenge = await a.call("/auth/challenge", "POST");
  const stolen = await send("https://127.0.0.1:8788/", "POST", { ...challenge, sub: "A" });
  await thief.call("/auth/google", "POST", stolen, 401);
  await a.call("/auth/google", "POST", stolen);
  await a.call("/auth/google", "POST", stolen, 401);
  const body = await a.login("A");
  await a.call("/auth/google", "POST", body, 401);
});
test("DPoP binding and replay, refresh rotation, key loss and remote revocation", async () => {
  const a = await device(),
    other = await device();
  await a.login("A");
  const old = a.tokens,
    path = "/v1/me";
  const jti = randomUUID();
  const me = await a.call(path, "GET", undefined, 200, { jti });
  for (const fault of [
    { jti },
    { htm: "PUT" },
    { htu: `${origin}/other` },
    { iat: 0 },
    { ath: "wrong" },
  ])
    await a.call(path, "GET", undefined, 401, fault);
  await other.call(path, "GET", undefined, 401, {}, old);
  await other.refresh(old.refresh, 401);
  await a.refresh();
  await a.call(path);
  await a.refresh(old.refresh, 401);
  await a.call(path, "GET", undefined, 401);
  await a.refresh(undefined, 401);
  await a.login("A");
  await other.login("A");
  await other.call(`/v1/devices/${me.device}`, "DELETE");
  await a.call(path, "GET", undefined, 401);
  await a.refresh(undefined, 401);
  await a.login("A", undefined, 401);
});
test("D1 role and membership before family SQLite, invite race, removal, leave and deletion", async () => {
  const [a, b, c, d] = await Promise.all([device(), device(), device(), device()]);
  for (const [dev, sub] of [
    [a, "A"],
    [b, "B"],
    [c, "C"],
    [d, "D"],
  ])
    await dev.login(sub);
  const create = async (dev, name) => {
    const { id } = await dev.call("/v1/families", "POST", { name });
    const root = `/v1/families/${id}`;
    assert.deepEqual(await dev.call(`${root}/registration`), { label: null });
    await dev.call(`${root}/registration`, "PUT", { label: name });
    return root;
  };
  const family = await create(a, "first"),
    other = await create(c, "other"),
    record = `${family}/registration`;
  assert.deepEqual(await c.call(`${other}/registration`), { label: "other" });
  await c.call(record, "GET", undefined, 403);
  await c.call(record, "PUT", { label: "wrong" }, 403);
  const invite = await a.call(`${family}/invite`, "POST");
  assert.equal((await b.call("/v1/inspect", "POST", invite)).name, "first");
  await b.call("/v1/accept", "POST", invite);
  await c.call("/v1/accept", "POST", invite, 403);
  assert.deepEqual(await b.call(record), { label: "first" });
  await b.call(`${family}/invite`, "POST", undefined, 403);
  await b.call(`${family}/remove`, "DELETE", undefined, 403);
  await a.call(`${family}/leave`, "POST", undefined, 403);
  await a.call(`${family}/members/${b.tokens.sub}`, "DELETE");
  await b.call(record, "GET", undefined, 403);
  await b.call("/v1/accept", "POST", await a.call(`${family}/invite`, "POST"));
  await b.call(`${family}/leave`, "POST");
  await b.call(record, "GET", undefined, 403);
  const race = await a.call(`${family}/invite`, "POST");
  const results = await Promise.allSettled(
    [b, d].map((dev) => dev.call("/v1/accept", "POST", race)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(results.find((r) => r.status === "rejected").reason.message, /got 403/);
  await a.call(`${family}/remove`, "DELETE");
  await a.call(record, "GET", undefined, 403);
  assert.deepEqual(await c.call(`${other}/registration`), { label: "other" });
});

test("expired QR and sessions fail against the same local D1", async () => {
  const { execFileSync } = await import("node:child_process");
  const state = process.env.SECURITY_STATE;
  assert.ok(state);
  const [a, b] = await Promise.all([device(), device()]);
  await a.login("A");
  await b.login("B");
  const { id } = await a.call("/v1/families", "POST", { name: "expired" });
  const invite = await a.call(`/v1/families/${id}/invite`, "POST");
  // Age the records via local D1 only. No test-only endpoints or authentication bypass.
  function execute(command) {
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
        "--local",
        "--persist-to",
        state,
        "--command",
        command,
      ],
      { stdio: "pipe" },
    );
  }
  execute("UPDATE invitations SET expires=1");
  await b.call("/v1/accept", "POST", invite, 403);
  // Reproduce interruption after the D1 marker and before DO erasure.
  execute("UPDATE families SET deleting=1 WHERE name='expired'");
  await a.call(`/v1/families/${id}/registration`, "GET", undefined, 403);
  await a.call(`/v1/families/${id}/invite`, "POST", undefined, 403);
  assert.equal((await a.call("/v1/me")).families.find((f) => f.id === id).deleting, 1);
  await a.call(`/v1/families/${id}/remove`, "DELETE");
  assert.equal(
    (await a.call("/v1/me")).families.some((f) => f.id === id),
    false,
  );
  execute("UPDATE sessions SET expires=1");
  await a.call("/v1/me", "GET", undefined, 401);
  await b.refresh(undefined, 401);
});

test("same Android key, different account cannot inherit membership or revoke other account", async () => {
  const a = await device();
  await a.login("A");
  const me = await a.call("/v1/me");
  const { id } = await a.call("/v1/families", "POST", { name: "A" });
  await a.login("C");
  const other = await a.call("/v1/me");
  assert.notEqual(me.device, other.device);
  assert.equal(
    other.families.some((f) => f.id === id),
    false,
  );
  await a.call(`/v1/devices/${me.device}`, "DELETE", undefined, 403);
  await a.call(`/v1/families/${id}/registration`, "GET", undefined, 403);
  await a.login("A");
  await a.call(`/v1/families/${id}/registration`, "PUT", { label: "recovered" });
  assert.deepEqual(await a.call(`/v1/families/${id}/registration`), { label: "recovered" });
});
