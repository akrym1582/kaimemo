const { isDeepStrictEqual } = require("node:util");
const { approvedRegular, regularPins } = require("../../packages/contracts/regular.ts");
const { approvedPilot } = require("../../packages/contracts/approval.ts");
let baseline;
module.exports = function regular(env) {
  const embed = env === process.env && process.argv[2] === "export:embed";
  const root = embed && baseline && env.EXPO_PUBLIC_PROJECT_ROOT === __dirname;
  const allowed = [
    "REGULAR_APPLICATION_ID",
    "REGULAR_ORIGIN",
    "REGULAR_WEB_CLIENT",
    "REGULAR_ANDROID_CLIENT",
    "REGULAR_CERT_SHA1",
    "REGULAR_CERT_SHA256",
  ];
  if (
    env.EXPO_PUBLIC_MODE !== "regular" ||
    approvedPilot() ||
    Object.keys(env).some(
      (k) =>
        (k.startsWith("EXPO_PUBLIC_") &&
          k !== "EXPO_PUBLIC_MODE" &&
          !(root && k === "EXPO_PUBLIC_PROJECT_ROOT")) ||
        (/^(PREVIEW_|PILOT_|AI_|REGULAR_|GOOGLE_|LOCAL_TEST_|OPENAI_|ACCESS_KEY)/.test(k) &&
          !allowed.includes(k)),
    )
  )
    throw Error("Mixed build configuration");
  const pins = regularPins.parse(approvedRegular());
  const requested = {
    package: env.REGULAR_APPLICATION_ID,
    origin: env.REGULAR_ORIGIN,
    web: env.REGULAR_WEB_CLIENT,
    android: env.REGULAR_ANDROID_CLIENT,
    sha1: env.REGULAR_CERT_SHA1,
    sha256: env.REGULAR_CERT_SHA256,
  };
  if (!isDeepStrictEqual(pins, requested) || (baseline && !isDeepStrictEqual(pins, baseline)))
    throw Error("Regular approval mismatch");
  if (embed) baseline ??= Object.freeze(pins);
  return pins;
};
