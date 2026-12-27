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
