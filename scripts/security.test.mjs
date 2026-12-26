import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
const origin = "https://127.0.0.1:8787";
async function send(url, method, body, headers = {}, status = 200) {
  const response = await fetch(url, {
    method,
    body: body && JSON.stringify(body),
    headers: { ...headers, "Content-Type": "application/json" },
  });
  assert.equal(
    response.status,
    status,
    `${method} ${url} expected ${status} got ${response.status}`,
  );
  return response.json();
}
async function device() {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  let tokens;
  async function call(path, method = "GET", body, status = 200, override = {}, session = tokens) {
    const access = path.startsWith("/v1/") ? session.access : undefined;
    const jwt = await new SignJWT({
      htm: method,
      htu: origin + path,
      jti: randomUUID(),
      iat: Math.floor(Date.now() / 1000),
      ...(access ? { ath: createHash("sha256").update(access).digest("base64url") } : {}),
      ...override,
    })
      .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
      .sign(privateKey);
    return send(
      origin + path,
      method,
      body,
      { DPoP: jwt, ...(access ? { Authorization: `DPoP ${access}` } : {}) },
      status,
    );
  }
  async function login(sub, fault, status = 200) {
    const { nonce } = await send(`${origin}/auth/challenge`, "POST");
    const body = await send("https://127.0.0.1:8788/", "POST", { sub, nonce, fault });
    const result = await call("/auth/google", "POST", body, status);
    if (status === 200) tokens = result;
    return body;
  }
  async function refresh(old = tokens.refresh, status = 200) {
    const result = await call("/auth/refresh", "POST", { refresh: old }, status);
    if (status === 200) tokens = result;
  }
  return {
    call,
    login,
    refresh,
    get tokens() {
      return tokens;
    },
  };
}
test("Google ID signature, audience, issuer, lifetime and one-use nonce", async () => {
  const a = await device();
  for (const fault of ["signature", "issuer", "audience", "iat", "expiration", "nonce"])
    await a.login("A", fault, 401);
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
  function age(table) {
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
        `UPDATE ${table} SET expires=1`,
      ],
      { stdio: "pipe" },
    );
  }
  age("invitations");
  await b.call("/v1/accept", "POST", invite, 403);
  age("sessions");
  await a.call("/v1/me", "GET", undefined, 401);
  await b.refresh(undefined, 401);
});
