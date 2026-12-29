// Run the Android Gradle bundle command in an isolated, synthetic workspace.
// Never patch the checked-out approval file or retain the resulting bundle.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { approvedPilot } from "../packages/contracts/approval.ts";

assert.equal(approvedPilot(), null);
const pins = {
  package: "jp.kaimemo.preview",
  origin: "https://kaimemo.synthetic.workers.dev",
  android: "123456-fakeandroid.apps.googleusercontent.com",
  web: "123456-fakeweb.apps.googleusercontent.com",
  sha1: "A".repeat(40),
  sha256: "B".repeat(64),
};
const root = mkdtempSync(join(tmpdir(), "kaimemo-embed-"));
try {
  const files = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "apps/mobile",
      "scripts/build.sh",
      "apps/api/package.json",
      "packages",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "tsconfig.json",
    ],
    { encoding: "utf8" },
  );
  for (const file of files.split("\0").filter(Boolean)) {
    if (file === "packages/contracts/approval.ts") continue;
    const dest = join(root, file);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(file, dest);
  }
  writeFileSync(
    join(root, "packages/contracts/approval.ts"),
    `export function approvedPilot(){return ${JSON.stringify(pins)};}`,
  );
  execFileSync("pnpm", ["install", "--offline", "--frozen-lockfile", "--ignore-scripts"], {
    cwd: root,
    stdio: "inherit",
  });
  const owner = process.argv[2] === "owner";
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    CI: "1",
    NODE_ENV: "production",
    EXPO_OFFLINE: "1",
    EXPO_NO_DOTENV: "1",
    EXPO_NO_TELEMETRY: "1",
    EXPO_PUBLIC_MODE: owner ? "owner" : "preview",
    PREVIEW_APPLICATION_ID: pins.package,
    PREVIEW_ORIGIN: pins.origin,
    PREVIEW_ANDROID_CLIENT: pins.android,
    PREVIEW_WEB_CLIENT: pins.web,
    PREVIEW_CERT_SHA1: pins.sha1,
    PREVIEW_CERT_SHA256: pins.sha256,
  };
  if (owner) {
    execFileSync("bash", ["scripts/build.sh", "owner"], {
      cwd: root,
      stdio: "inherit",
      env: {
        ...env,
        HOME: process.env.HOME,
        PNPM_HOME: process.env.PNPM_HOME,
        LANG: process.env.LANG,
        ANDROID_HOME: process.env.ANDROID_HOME,
        ANDROID_USER_HOME: process.env.ANDROID_USER_HOME,
        JAVA_TOOL_OPTIONS: process.env.JAVA_TOOL_OPTIONS,
        JAVA_HOME: process.env.JAVA_HOME,
        GRADLE_USER_HOME: process.env.GRADLE_USER_HOME ?? join(process.env.HOME, ".gradle"),
      },
    });
    console.log(readFileSync(join(root, "evidence/owner/permissions.txt"), "utf8"));
  } else {
    const bundle = join(root, "output", "index.android.bundle");
    execFileSync(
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
        join(root, "output", "res"),
        "--max-workers",
        "2",
      ],
      {
        cwd: join(root, "apps/mobile"),
        stdio: "inherit",
        timeout: 240000,
        env,
      },
    );
    const bytes = readFileSync(bundle);
    for (const value of Object.values(pins)) assert.ok(bytes.includes(value));
    assert.ok(!bytes.includes("127.0.0.1:878"));
    console.log("Expo Android export:embed passed with synthetic pins");
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
