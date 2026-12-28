import { test } from "vitest";
import assert from "node:assert/strict";
import release, { verifiedBindings } from "./regular";
import { ordinary, releaseOrigin } from "./identity";
const pins = {
  package: "jp.kaimemo.regular",
  origin: "https://kaimemo-regular.synthetic.workers.dev",
  web: "123456-regularweb.apps.googleusercontent.com",
  android: "123456-regularandroid.apps.googleusercontent.com",
  sha1: "A".repeat(40),
  sha256: "B".repeat(64),
};
const storage = { databaseMarker: crypto.randomUUID(), storeProbe: "a".repeat(64) };
function fixture() {
  return {
    REGULAR_SESSION_KEY: "z".repeat(43),
    REGULAR_SIGNUP: "approved-v1",
    REGULAR_WEB_CLIENT: pins.web,
    REGULAR_ANDROID_CLIENT: pins.android,
    REGULAR_DB: {
      withSession: () => ({ prepare: () => ({ first: async () => storage.databaseMarker }) }),
    },
    REGULAR_FAMILIES: { idFromName: () => storage.storeProbe },
    ENTRY_LIMIT: { limit: async () => ({ success: true }) },
  } as unknown as Parameters<typeof verifiedBindings>[1];
}
test("regular entry is closed without the private approval, no pilot or synthetic fallbacks", async () => {
  const env = fixture();
  assert.equal((await release.fetch(new Request(`${pins.origin}/health`), env)).status, 404);
  const verified = await verifiedBindings(pins.origin, env, pins, storage);
  assert.ok(verified && ordinary(verified));
  assert.equal(verified[releaseOrigin], pins.origin);
  assert.equal(verified.LOCAL_TEST_JWK, undefined);
  for (const bad of [
    null,
    { ...pins, web: pins.android },
    { ...pins, package: "jp.kaimemo.preview" },
    { ...pins, origin: "https://kaimemo.synthetic.workers.dev" },
    { ...pins, web: "999999-fake.apps.googleusercontent.com" },
  ])
    assert.equal(await verifiedBindings(pins.origin, env, bad, storage), undefined);
  for (const bad of [
    null,
    { ...storage, databaseMarker: crypto.randomUUID() },
    { ...storage, storeProbe: "b".repeat(64) },
  ])
    assert.equal(await verifiedBindings(pins.origin, env, pins, bad), undefined);
  for (const overrides of [
    { REGULAR_SIGNUP: "off" },
    { REGULAR_WEB_CLIENT: pins.android },
    { REGULAR_SESSION_KEY: "" },
    { LOCAL_TEST_JWK: "" },
    { PILOT_ONLY: "1" },
    {
      AI: {
        run: async () => {
          throw Error("disabled");
        },
      },
    },
    { AIG_RUN_TOKEN: "x".repeat(40) },
    { OPENAI_API_KEY: "forbidden" },
    { AI_PROVIDER: "synthetic" },
    { MASKED: {} },
    { ACCESS_KEY: "x" },
    { DB: {} },
    { FAMILY_DB: {} },
    { TASKS: {} },
  ])
    assert.equal(
      await verifiedBindings(pins.origin, { ...env, ...overrides }, pins, storage),
      undefined,
    );
  for (const url of [
    pins.origin.replace("https", "http"),
    `${pins.origin}.example`,
    `${pins.origin}:444`,
  ])
    assert.equal(await verifiedBindings(url, env, pins, storage), undefined);
});
