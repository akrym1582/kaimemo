import { workerRequest } from "./worker-route.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
test("only fixed Worker routes reach transport and redirects never authorize", async () => {
  const origin = "https://kaimemo-regular.synthetic.workers.dev";
  const seen: string[] = [];
  const send: typeof fetch = async (url, options) => {
    seen.push(String(url));
    assert.equal(options?.redirect, "error");
    return new Response();
  };
  const get = { method: "GET" };
  for (const path of [
    "/history",
    "/v1/me?x=1",
    "/v1/me#",
    "//other.example",
    "https://other.example",
    "/v1/../me",
    "/v1/%2fme",
    "/v1/\\me",
    "/auth/google",
    "/enroll/request",
    "/v1/families/other/luna",
  ])
    await assert.rejects(workerRequest(origin, path, get, send));
  for (const bad of [
    `${origin}/`,
    `${origin}:443`,
    `${origin}.example`,
    origin.replace("https", "http"),
    "https://kaimemo.synthetic.workers.dev",
  ])
    await assert.rejects(workerRequest(bad, "/v1/me", get, send));
  assert.deepEqual(seen, []);
  const id = crypto.randomUUID();
  for (const [method, path] of [
    ["POST", "/auth/google"],
    ["POST", `/v1/families/${id}/luna`],
    ["POST", "/auth/refresh"],
    ["GET", "/v1/me"],
    ["POST", `/v1/families/${id}/operations`],
    ["GET", `/v1/families/${id}/changes`],
    ["DELETE", `/v1/devices/${id}`],
  ]) {
    await workerRequest(origin, path, { method }, send);
    assert.equal(seen.at(-1), origin + path);
  }
  await assert.rejects(
    workerRequest(origin, "/v1/me", get, async () => Response.redirect("https://other.example")),
  );
});

test("owner keeps the approved pilot origin for enrolment, data and receipt requests", async () => {
  const base = "https://kaimemo.synthetic.workers.dev";
  const path = "/v1/families/00000000-0000-4000-8000-000000000000/luna";
  let calls = 0;
  const send: typeof fetch = async (url, options) => {
    calls++;
    assert.equal(options?.redirect, "error");
    assert.ok(String(url).startsWith(base + "/"));
    return new Response();
  };
  for (const route of ["/enroll/request", "/enroll/challenge", path, "/v1/logout"])
    await workerRequest(base, route, { method: "POST" }, send, true);
  for (const origin of [
    "https://kaimemo-regular.synthetic.workers.dev",
    base + "/other",
    base.replace("https:", "http:"),
  ])
    await assert.rejects(workerRequest(origin, path, { method: "POST" }, send, true));
  await assert.rejects(workerRequest(base, "/history", { method: "GET" }, send, true));
  assert.equal(calls, 4);
});
