import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const load = createRequire(import.meta.url);
const preview = load("./preview-config.cjs");
const app = load("./app.config.js");
const proposed = {
  EXPO_PUBLIC_MODE: "preview",
  PREVIEW_APPLICATION_ID: "jp.kaimemo.preview",
  PREVIEW_ORIGIN: "https://kaimemo.synthetic.workers.dev",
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
    { PREVIEW_ORIGIN: "http://kaimemo.synthetic.workers.dev" },
    { PREVIEW_ORIGIN: "https://kaimemo-preview.synthetic.workers.dev" },
    { PREVIEW_ORIGIN: "https://other.synthetic.workers.dev" },
    { PREVIEW_ORIGIN: "https://kaimemo.nested.synthetic.workers.dev" },
    { PREVIEW_ORIGIN: "https://kaimemo.synthetic.workers.dev:8443" },
    { PREVIEW_WEB_CLIENT: proposed.PREVIEW_ANDROID_CLIENT },
    { PREVIEW_CERT_SHA1: "short" },
    { LOCAL_TEST_JWK: "synthetic" },
    { EXPO_PUBLIC_TOKEN: "test" },
    { AI_TIMEOUT_TEST_JOB: "test" },
    { ACCESS_KEY: "test" },
    { AIG_RUN_TOKEN: "test" },
    { OWNER_LUNA_CONFIG: "test" },
  ])
    assert.throws(() => preview({ ...proposed, ...invalid }));
  const before = process.env;
  try {
    process.env = { NODE_ENV: "test", ...proposed };
    assert.throws(() => app(), /disabled pending approval/);
    process.env = { NODE_ENV: "test", ...proposed, EXPO_PUBLIC_MODE: "owner" };
    assert.throws(() => app(), /disabled pending approval/);
    process.env = { NODE_ENV: "test", EXPO_PUBLIC_MODE: "demo" };
    const demo = app();
    assert.equal(demo.android.package, "jp.kaimemo.demo");
    assert.ok(demo.android.blockedPermissions.includes("android.permission.INTERNET"));
    assert.deepEqual(demo.android.intentFilters, []);
    process.env = { NODE_ENV: "test", EXPO_PUBLIC_MODE: "offline" };
    const offline = app().android;
    assert.equal(offline.package, "jp.kaimemo.offline");
    assert.equal(offline.allowBackup, false);
    assert.deepEqual(offline.intentFilters, []);
    for (const perm of ["INTERNET", "ACCESS_NETWORK_STATE", "READ_MEDIA_IMAGES", "RECORD_AUDIO"])
      assert.ok(offline.blockedPermissions.includes(`android.permission.${perm}`));
    assert.ok(!offline.blockedPermissions.includes("android.permission.CAMERA"));
    process.env = { NODE_ENV: "test", EXPO_PUBLIC_MODE: "production" };
    assert.throws(() => app());
  } finally {
    process.env = before;
  }
});

import { checkPins } from "../../packages/contracts/preview.ts";

test("承認記録と Android・Worker の一致を必須にする", () => {
  const { pins } = preview(proposed);
  const worker = {
    origin: pins.origin,
    GOOGLE_CLIENT_ID: pins.web,
    GOOGLE_ANDROID_CLIENT_ID: pins.android,
  };
  assert.equal(checkPins(pins, pins, worker).issuer, pins.origin);
  assert.throws(() => checkPins(null, pins, worker));
  for (const override of [
    { origin: "https://kaimemo.other.workers.dev" },
    { sha256: "C".repeat(64) },
    { android: "123456-other.apps.googleusercontent.com" },
  ])
    assert.throws(() => checkPins(pins, { ...pins, ...override }, worker));
  for (const override of [
    { origin: "https://kaimemo.other.workers.dev" },
    { GOOGLE_CLIENT_ID: pins.android },
    { LOCAL_TEST_JWK: "test" },
  ])
    assert.throws(() => checkPins(pins, pins, { ...worker, ...override }));
});

test("手入力専用ビルドは HTTPS のみでカメラと共有受信を許可しない", () => {
  const before = process.env;
  try {
    process.env = { NODE_ENV: "test", EXPO_PUBLIC_MODE: "manual" };
    const { android, plugins } = app();
    assert.equal(android.package, "jp.kaimemo.manual");
    assert.deepEqual(android.intentFilters, []);
    for (const perm of ["CAMERA", "READ_MEDIA_IMAGES", "READ_EXTERNAL_STORAGE", "RECORD_AUDIO"])
      assert.ok(android.blockedPermissions.includes(`android.permission.${perm}`));
    assert.ok(!android.blockedPermissions.includes("android.permission.INTERNET"));
    assert.ok(!plugins.some((p: unknown) => Array.isArray(p) && p[0] === "expo-camera"));
    assert.ok(plugins.some((p: unknown) => typeof p === "function" && p.name === "localTrust"));
  } finally {
    process.env = before;
  }
});

test("Expo 55 の同一プロセス再読込だけを許可し、承認も毎回検査する", () => {
  const before = process.env;
  const argv = process.argv;
  const approvalId = load.resolve("../../packages/contracts/approval.ts");
  const configId = load.resolve("./preview-config.cjs");
  const original = load.cache[configId];
  delete load.cache[configId];
  const validate = load("./preview-config.cjs");
  load(approvalId);
  const approvalModule = load.cache[approvalId];
  assert.ok(approvalModule);
  const actual = approvalModule.exports;
  try {
    process.argv = [process.execPath, "expo", "export:embed"];
    process.env = { NODE_ENV: "test", ...proposed, EXPO_PUBLIC_PROJECT_ROOT: import.meta.dirname };
    const env = process.env;
    assert.throws(() => app(), /Unexpected preview override/);
    // Validating a separate record never authorizes the initial injected value.
    const { pins } = validate(proposed);
    assert.throws(() => validate(env), /Unexpected preview override/);
    delete env.EXPO_PUBLIC_PROJECT_ROOT;
    let approved: typeof pins | null = pins;
    approvalModule.exports = { approvedPilot: () => approved };
    assert.equal(app().android.package, pins.package);
    env.EXPO_PUBLIC_PROJECT_ROOT = import.meta.dirname;
    assert.equal(app().android.package, pins.package);
    assert.deepEqual(validate(env).pins, pins);
    assert.throws(() => validate({ ...env }), /Unexpected preview override/);
    for (const [key, value] of Object.entries({
      EXPO_PUBLIC_PROJECT_ROOT: `${import.meta.dirname}/..`,
      EXPO_PUBLIC_TOKEN: "fake",
      AI_PROVIDER: "fake",
      LOCAL_TEST_JWK: "fake",
      ACCESS_KEY: "fake",
      PREVIEW_ORIGIN: "https://kaimemo.other.workers.dev",
      PREVIEW_WEB_CLIENT: "123456-other.apps.googleusercontent.com",
      PREVIEW_ANDROID_CLIENT: "123456-other.apps.googleusercontent.com",
      PREVIEW_CERT_SHA1: "C".repeat(40),
      PREVIEW_CERT_SHA256: "C".repeat(64),
    })) {
      const old = env[key];
      env[key] = value;
      assert.throws(
        () => validate(env),
        /Unexpected preview override|Preview changed during export/,
      );
      if (old === undefined) delete env[key];
      else env[key] = old;
    }
    process.argv[2] = "prebuild";
    assert.throws(() => app(), /Unexpected preview override/);
    process.argv[2] = "export:embed";
    approved = { ...pins, sha1: "C".repeat(40) };
    assert.throws(() => app(), /Preview mismatch/);
    approvalModule.exports = actual;
    assert.throws(() => app(), /disabled pending approval/);
  } finally {
    approvalModule.exports = actual;
    load.cache[configId] = original;
    process.argv = argv;
    process.env = before;
  }
});
