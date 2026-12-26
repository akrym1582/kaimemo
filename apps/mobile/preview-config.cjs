// Validate a proposed public configuration without authorizing builds or network access.
const { proposal } = require("../../packages/contracts/preview.ts");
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
  if (
    Object.keys(env).some(
      (k) =>
        (k.startsWith("EXPO_PUBLIC_") && k !== "EXPO_PUBLIC_MODE") ||
        k.startsWith("AI_") ||
        k === "LOCAL_TEST_JWK" ||
        k === "ACCESS_KEY",
    )
  )
    throw Error("Unexpected preview override");
  return Object.freeze({
    android: { package: spec.package, allowBackup: false, usesCleartextTraffic: false },
    origin: spec.origin,
    clientId: spec.web,
    pins: Object.freeze(spec),
  });
};
