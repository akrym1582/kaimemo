// Validate a proposed public configuration without authorizing builds or network access.
const { isDeepStrictEqual } = require("node:util");
const { proposal } = require("../../packages/contracts/preview.ts");
// Expo 55 starts Metro, which adds the app root, then reads app.config.js again.
// Only a clean first pass in this CLI process can establish the reload baseline.
let embedPins;
module.exports = function preview(env) {
  if (env.EXPO_PUBLIC_MODE !== "preview") throw Error("Wrong build mode");
  const spec = proposal.parse({
    package: env.PREVIEW_APPLICATION_ID,
    origin: env.PREVIEW_ORIGIN,
    android: env.PREVIEW_ANDROID_CLIENT,
    web: env.PREVIEW_WEB_CLIENT,
    sha1: env.PREVIEW_CERT_SHA1,
    sha256: env.PREVIEW_CERT_SHA256,
  });
  const embed = env === process.env && process.argv[2] === "export:embed";
  if (embed && embedPins && !isDeepStrictEqual(spec, embedPins))
    throw Error("Preview changed during export");
  const metroRoot = embed && embedPins && env.EXPO_PUBLIC_PROJECT_ROOT === __dirname;
  if (
    Object.keys(env).some(
      (k) =>
        (k.startsWith("EXPO_PUBLIC_") &&
          k !== "EXPO_PUBLIC_MODE" &&
          !(metroRoot && k === "EXPO_PUBLIC_PROJECT_ROOT")) ||
        k.startsWith("AI_") ||
        k === "LOCAL_TEST_JWK" ||
        k === "ACCESS_KEY",
    )
  )
    throw Error("Unexpected preview override");
  if (embed) embedPins ??= Object.freeze(spec);
  return Object.freeze({
    android: { package: spec.package, allowBackup: false, usesCleartextTraffic: false },
    origin: spec.origin,
    clientId: spec.web,
    pins: Object.freeze(spec),
  });
};
