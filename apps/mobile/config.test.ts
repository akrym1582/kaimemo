import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
const load = createRequire(import.meta.url);
const preview = load("./preview-config.cjs");
const app = load("./app.config.js");
const proposed = {
  EXPO_PUBLIC_MODE: "preview",
  PREVIEW_APPLICATION_ID: "jp.kaimemo.preview",
  PREVIEW_ORIGIN: "https://kaimemo-preview.synthetic.workers.dev",
  PREVIEW_ANDROID_CLIENT: "123456-fakeandroid.apps.googleusercontent.com",
  PREVIEW_WEB_CLIENT: "123456-fakeweb.apps.googleusercontent.com",
  PREVIEW_CERT_SHA1: "A".repeat(40),
  PREVIEW_CERT_SHA256: "B".repeat(64),
};
test("家族試用の設定不足・ID混同・不正な接続先・試験鍵は拒否。完全な仮設定でもビルド禁止", () => {
  const config = preview(proposed);
  assert.equal(config.android.package, "jp.kaimemo.preview");
  assert.equal(config.clientId, proposed.PREVIEW_WEB_CLIENT);
  for (const key of Object.keys(proposed).filter((k) => k.startsWith("PREVIEW_")))
    assert.throws(() => preview({ ...proposed, [key]: undefined }));
  for (const invalid of [
    { PREVIEW_APPLICATION_ID: "jp.kaimemo.demo" },
    { PREVIEW_ORIGIN: "https://127.0.0.1:8787" },
    { PREVIEW_ORIGIN: `${proposed.PREVIEW_ORIGIN}.evil.test` },
    { PREVIEW_ORIGIN: "http://kaimemo-preview.synthetic.workers.dev" },
    { PREVIEW_WEB_CLIENT: proposed.PREVIEW_ANDROID_CLIENT },
    { PREVIEW_CERT_SHA1: "short" },
    { LOCAL_TEST_JWK: "synthetic" },
    { EXPO_PUBLIC_TOKEN: "test" },
  ])
    assert.throws(() => preview({ ...proposed, ...invalid }));
  const before = process.env;
  try {
    process.env = { NODE_ENV: "test", ...proposed };
    assert.throws(() => app(), /disabled pending approval/);
    process.env = { NODE_ENV: "test", EXPO_PUBLIC_MODE: "demo" };
    const demo = app();
    assert.equal(demo.android.package, "jp.kaimemo.demo");
    assert.ok(demo.android.blockedPermissions.includes("android.permission.INTERNET"));
    assert.deepEqual(demo.android.intentFilters, []);
    process.env = { NODE_ENV: "test", EXPO_PUBLIC_MODE: "production" };
    assert.throws(() => app());
  } finally {
    process.env = before;
  }
});
