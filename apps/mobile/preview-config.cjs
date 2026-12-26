// Validate a proposed public configuration without authorizing builds or network access.
const { z } = require("zod");
const client = z.string().regex(/^\d{6,}-[a-z0-9]+\.apps\.googleusercontent\.com$/);
const proposal = z
  .strictObject({
    package: z.literal("jp.kaimemo.preview"),
    origin: z.string().regex(/^https:\/\/kaimemo-preview\.[a-z0-9-]+\.workers\.dev$/),
    android: client,
    web: client,
    sha1: z.string().regex(/^[A-F0-9]{40}$/),
    sha256: z.string().regex(/^[A-F0-9]{64}$/),
  })
  .refine((v) => v.android !== v.web && v.android.split("-")[0] === v.web.split("-")[0]);
module.exports = function preview(env) {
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
        ["LOCAL_TEST_JWK", "AI_RETRY_TEST"].includes(k),
    )
  )
    throw Error("Unexpected preview override");
  return Object.freeze({
    android: { package: spec.package, allowBackup: false, usesCleartextTraffic: false },
    origin: spec.origin,
    clientId: spec.web,
  });
};
