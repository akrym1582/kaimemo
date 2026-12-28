// Synthetic PR-only build in a disposable checkout. No signing, no upload.
import assert from "node:assert/strict";
import { execFileSync as run } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, cpSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approvedRegular } from "../packages/contracts/regular.ts";
import { approvedPilot } from "../packages/contracts/approval.ts";
assert.equal(approvedRegular(), null);
assert.equal(approvedPilot(), null);
const pins = {
  package: "jp.kaimemo.regular",
  origin: "https://kaimemo-regular.synthetic.workers.dev",
  web: "123456-regularweb.apps.googleusercontent.com",
  android: "123456-regularandroid.apps.googleusercontent.com",
  sha1: "A".repeat(40),
  sha256: "B".repeat(64),
};
const root = mkdtempSync(join(tmpdir(), "regular-build-"));
try {
  for (const file of run(
    "git",
    [
      "ls-files",
      "-z",
      "apps/mobile",
      "apps/api/package.json",
      "packages",
      "scripts/build.sh",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "tsconfig.json",
    ],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean))
    cpSync(file, join(root, file));
  const file = join(root, "packages/contracts/regular.ts");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace("return null;", `return ${JSON.stringify(pins)};`),
  );
  const env = {
    ...Object.fromEntries(
      [
        "PATH",
        "HOME",
        "PNPM_HOME",
        "JAVA_HOME",
        "ANDROID_HOME",
        "ANDROID_SDK_ROOT",
        "GRADLE_USER_HOME",
        "ANDROID_USER_HOME",
        "JAVA_TOOL_OPTIONS",
        "LANG",
      ].map((k) => [k, process.env[k]]),
    ),
    CI: "1",
    EXPO_NO_DOTENV: "1",
    EXPO_OFFLINE: "1",
    EXPO_NO_TELEMETRY: "1",
    REGULAR_APPLICATION_ID: pins.package,
    REGULAR_ORIGIN: pins.origin,
    REGULAR_WEB_CLIENT: pins.web,
    REGULAR_ANDROID_CLIENT: pins.android,
    REGULAR_CERT_SHA1: pins.sha1,
    REGULAR_CERT_SHA256: pins.sha256,
  };
  const options = { cwd: root, env, stdio: "inherit" };
  // pnpm/action-setup selects a different store via PNPM_HOME on hosted runners.
  const store = (cwd, environment) =>
    run("pnpm", ["store", "path"], { cwd, env: environment, encoding: "utf8" }).trim();
  assert.equal(store(root, env), store(process.cwd(), process.env));
  run("pnpm", ["install", "--offline", "--frozen-lockfile", "--ignore-scripts"], options);
  const app = join(root, "apps/mobile");
  const proposed = { ...env, EXPO_PUBLIC_MODE: "regular" };
  const load = createRequire(import.meta.url);
  assert.throws(() => load("../apps/mobile/regular-config.cjs")(proposed));
  const config = load(join(app, "regular-config.cjs"));
  assert.deepEqual(config(proposed), pins);
  for (const key of Object.keys(proposed).filter((k) => k.startsWith("REGULAR_"))) {
    assert.throws(() => config({ ...proposed, [key]: undefined }));
    assert.throws(() => config({ ...proposed, [key]: "other" }));
  }
  for (const key of [
    "PREVIEW_ORIGIN",
    "PILOT_ONLY",
    "REGULAR_SESSION_KEY",
    "LOCAL_TEST_JWK",
    "EXPO_PUBLIC_PROJECT_ROOT",
    "OPENAI_API_KEY",
    "ACCESS_KEY",
    "AI_PROVIDER",
  ])
    assert.throws(() => config({ ...proposed, [key]: "mixed" }));
  const bundle = join(root, "out/index.android.bundle");
  run(
    process.execPath,
    [
      join(root, "node_modules/expo/bin/cli"),
      "export:embed",
      "--platform",
      "android",
      "--entry-file",
      "index.ts",
      "--dev",
      "false",
      "--bundle-output",
      bundle,
      "--assets-dest",
      join(root, "out/res"),
      "--max-workers",
      "2",
    ],
    { ...options, cwd: app, env: { ...env, NODE_ENV: "production", EXPO_PUBLIC_MODE: "regular" } },
  );
  function audit(bytes) {
    // Metro can escape literals and Hermes uses UTF-16 for non-ASCII strings.
    const js = bytes
      .toString("utf8")
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
    const includes = (value) => js.includes(value) || bytes.includes(Buffer.from(value, "utf16le"));
    for (const pin of Object.values(pins)) assert.ok(js.includes(pin));
    for (const forbidden of [
      "127.0.0.1:878",
      "/network-check",
      "/redirect-trap",
      "fixture-only",
      "localhost:878",
      "/history",
      "api.openai.com",
      "openai.azure.com",
      "AIG_RUN_TOKEN",
      "cf-aig-authorization",
      "azure-openai/",
      "api.cloudflare.com",
      "gateway.ai.cloudflare.com",
      "openai/gpt-6-luna",
      "returnRawResponse",
      "creditNanoUsd",
      "r2.cloudflarestorage.com",
      "OPENAI_API_KEY",
      "client_secret",
      "REGULAR_SESSION_KEY",
      "CLOUDFLARE_API_TOKEN",
      "analytics.google.com",
      "app-measurement.com",
      "sentry.io",
      "架空",
      "試験用ログイン",
      "練習用",
      "見本レシート",
      "84d397ce-d164-4521-bd6f-1e66a9856ee0",
      "58a3852e-e204-4028-8195-c29a37b3e73e",
      "LOCAL_TEST_JWK",
      "local-test",
      "EXPO_PUBLIC_GOOGLE_CLIENT_ID",
    ])
      assert.ok(!includes(forbidden), forbidden);
    assert.ok(includes("Google でログイン"));
  }
  audit(readFileSync(bundle));
  if (process.argv.includes("--apk")) {
    run("bash", ["scripts/build.sh", "regular"], options);
    const main = join(app, "android/app/src/main");
    audit(
      run(
        "unzip",
        [
          "-p",
          join(app, "android/app/build/outputs/apk/release/app-release-unsigned.apk"),
          "assets/index.android.bundle",
        ],
        { maxBuffer: 32000000 },
      ),
    );
    const xml = readFileSync(join(main, "res/xml/regular_network.xml"), "utf8");
    assert.ok(
      xml.includes('cleartextTrafficPermitted="false"') &&
        xml.includes('src="system"') &&
        !/user|debug|@raw/.test(xml),
    );
    assert.ok(!existsSync(join(main, "res/raw/local_ca.crt")));
    const kotlin = readFileSync(join(main, "java/jp/kaimemo/regular/MainApplication.kt"), "utf8");
    for (const fragment of [
      new URL(pins.origin).hostname,
      "url.port == 443",
      "url.isHttps",
      "followRedirects(false)",
      "callTimeout(15,",
      "connectTimeout(5,",
      "followSslRedirects(false)",
    ])
      assert.ok(kotlin.includes(fragment));
    const report = join(root, "evidence/regular");
    for (const file of ["permissions.txt", "badging.txt", "unsigned.sha256", "manifest.txt"])
      cpSync(join(report, file), join("evidence/regular", file));
  }
  console.log("Synthetic regular build checks passed");
} finally {
  rmSync(root, { recursive: true, force: true });
}
