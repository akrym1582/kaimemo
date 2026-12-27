import assert from "node:assert/strict";
import { test } from "vitest";
import type { Bindings } from "./identity";
import pilot, { permitted } from "./pilot";

test("pilot template stays closed without independent approval and rejects local or extra bindings", async () => {
  const pins = {
    package: "jp.kaimemo.preview" as const,
    origin: "https://kaimemo.synthetic.workers.dev",
    sha1: "A".repeat(40),
    sha256: "B".repeat(64),
    android: "123456-android.apps.googleusercontent.com",
    web: "123456-web.apps.googleusercontent.com",
  };
  const url = `${pins.origin}/health`;
  const env = {
    PILOT_ONLY: "1",
    DB: {},
    FAMILY_DB: {},
    GOOGLE_CLIENT_ID: pins.web,
    GOOGLE_ANDROID_CLIENT_ID: pins.android,
    ACCESS_KEY: "A".repeat(43),
  } as Bindings;
  assert.ok(permitted(url, env, pins));
  for (const path of [
    "https://127.0.0.1:8787",
    url.replace("https", "http"),
    url.replace("synthetic", "other"),
    url.replace(".dev", ".dev.example.org"),
  ])
    assert.ok(!permitted(path, env, pins));
  for (const extra of [
    { GOOGLE_CLIENT_ID: pins.android },
    { ACCESS_KEY: "" },
    { LOCAL_TEST_JWK: "" },
    { AI_RETRY_TEST: "off" },
    { TASKS: {} },
    { MASKED: {} },
  ])
    assert.ok(!permitted(url, { ...env, ...extra } as Bindings, pins));
  assert.equal((await pilot.fetch(new Request(url), env)).status, 404);
});
