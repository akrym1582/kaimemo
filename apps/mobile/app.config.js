const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

function demoEntry(config) {
  return withAndroidManifest(config, (cfg) => {
    if (process.env.EXPO_PUBLIC_MODE === "upgrade") {
      cfg.modResults.manifest.instrumentation = [
        {
          $: {
            "android:name": "jp.kaimemo.device.PdfChecks",
            "android:targetPackage": "jp.kaimemo.manual",
          },
        },
      ];
    }
    const app = cfg.modResults.manifest.application[0];
    if (["upgrade", "owner"].includes(process.env.EXPO_PUBLIC_MODE)) {
      app.service ??= [];
      app.service.push({
        $: {
          "android:name": "jp.kaimemo.device.PdfSandbox",
          "android:exported": "false",
          "android:isolatedProcess": "true",
          "android:process": ":pdf",
        },
      });
    }
    if (["upgrade", "owner", "offline"].includes(process.env.EXPO_PUBLIC_MODE)) {
      // Expo Camera declares an optional Play Services barcode UI download.
      // The trial only needs its camera and the bundled Japanese OCR model.
      app["meta-data"] ??= [];
      app["meta-data"].push({
        $: { "android:name": "com.google.mlkit.vision.DEPENDENCIES", "tools:node": "remove" },
      });
    }
    const main = app.activity.find((a) => a.$["android:name"] === ".MainActivity");
    main["intent-filter"] = main["intent-filter"].filter((filter) =>
      filter.action.some((a) => a.$["android:name"] === "android.intent.action.MAIN"),
    );
    return cfg;
  });
}
function releaseTrust(config) {
  withAndroidManifest(config, (cfg) => {
    const attrs = cfg.modResults.manifest.application[0].$;
    attrs["android:usesCleartextTraffic"] = "false";
    attrs["android:networkSecurityConfig"] = "@xml/regular_network";
    return cfg;
  });
  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res/xml");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "regular_network.xml"),
        '<network-security-config><base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system" /></trust-anchors></base-config></network-security-config>',
      );
      return cfg;
    },
  ]);
}
function localTrust(config) {
  withAndroidManifest(config, (cfg) => {
    cfg.modResults.manifest.application[0].$["android:networkSecurityConfig"] =
      "@xml/kaimemo_trust";
    return cfg;
  });
  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res");
      for (const dir of ["xml", "raw"]) fs.mkdirSync(path.join(res, dir), { recursive: true });
      fs.copyFileSync(
        path.resolve(__dirname, "../../.tls/ca.crt"),
        path.join(res, "raw/local_ca.crt"),
      );
      fs.writeFileSync(
        path.join(res, "xml/kaimemo_trust.xml"),
        `<network-security-config>
     <domain-config cleartextTrafficPermitted="false">
       <domain includeSubdomains="false">127.0.0.1</domain>
       <trust-anchors><certificates src="@raw/local_ca" /></trust-anchors>
     </domain-config>
   </network-security-config>`,
      );
      return cfg;
    },
  ]);
}

module.exports = () => {
  const mode = process.env.EXPO_PUBLIC_MODE;
  let origin;
  if (mode === "regular") origin = require("./regular-config.cjs")(process.env).origin;
  const upgrade = mode === "upgrade";
  const owner = mode === "owner" || upgrade;
  if (mode === "owner" || mode === "preview") {
    const { pins } = require("./preview-config.cjs")(process.env);
    const approved = require("../../packages/contracts/approval.ts").approvedPilot();
    if (!approved) throw Error("Family preview disabled pending approval");
    const { checkPins } = require("../../packages/contracts/preview.ts");
    checkPins(approved, pins, {
      origin: pins.origin,
      GOOGLE_CLIENT_ID: pins.web,
      GOOGLE_ANDROID_CLIENT_ID: pins.android,
    });
    origin = pins.origin;
  }
  if (
    ![
      "upgrade",
      "owner",
      "offline",
      "demo",
      "e2e",
      "dev",
      "manual",
      "preview",
      "regular",
      "local",
    ].includes(mode)
  )
    throw new Error("Specify demo, manual, e2e or dev. Production builds are disabled.");
  const manual =
    owner || mode === "regular" || mode === "local" || mode === "manual" || mode === "preview";
  return {
    name: owner || mode === "regular" ? "かいメモ" : `kaimemo ${mode}`,
    slug: "kaimemo",
    version: owner ? "0.5.0" : mode === "offline" ? "0.3.0" : "0.2.0",
    userInterfaceStyle: "automatic",
    platforms: ["android"],
    android: {
      package: upgrade ? "jp.kaimemo.manual" : owner ? "jp.kaimemo.preview" : `jp.kaimemo.${mode}`,
      versionCode: owner ? 5 : mode === "offline" ? 3 : 2,
      allowBackup: false,
      intentFilters:
        ["demo", "offline"].includes(mode) || manual
          ? []
          : [
              {
                action: "SEND",
                category: ["DEFAULT"],
                data: ["application/pdf", "image/png", "image/jpeg"].map((mimeType) => ({
                  mimeType,
                })),
              },
            ],
      blockedPermissions: [
        ...(["demo", "offline"].includes(mode) || manual
          ? [
              ...(owner
                ? []
                : mode === "offline"
                  ? ["READ_MEDIA_VISUAL_USER_SELECTED"]
                  : ["CAMERA"]),
              ...(manual ? ["READ_MEDIA_VISUAL_USER_SELECTED"] : ["INTERNET"]),
              "ACCESS_NETWORK_STATE",
              "ACCESS_WIFI_STATE",
              "SYSTEM_ALERT_WINDOW",
              "VIBRATE",
              "WAKE_LOCK",
              "READ_MEDIA_IMAGES",
              "READ_MEDIA_VIDEO",
              "POST_NOTIFICATIONS",
              "USE_BIOMETRIC",
              "USE_FINGERPRINT",
              "RECEIVE_BOOT_COMPLETED",
            ].map((p) => `android.permission.${p}`)
          : []),
        ...(owner || ["demo", "offline"].includes(mode)
          ? ["com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE"]
          : []),
        "android.permission.RECORD_AUDIO",
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ],
    },
    plugins: [
      "expo-secure-store",
      ...((owner && !upgrade) || mode === "regular" ? [releaseTrust] : []),
      ["expo-sqlite", { useSQLCipher: true }],
      ...(manual && !owner ? [demoEntry] : [["expo-camera", { recordAudioAndroid: false }]]),
      ...(["demo", "offline"].includes(mode)
        ? [demoEntry]
        : owner
          ? upgrade
            ? [demoEntry, localTrust]
            : [demoEntry]
          : mode === "preview" || mode === "regular"
            ? []
            : [localTrust]),
      ...(manual ? [[require("./fixed-network.cjs"), { origin }]] : []),
      ...(mode === "dev" ? ["expo-dev-client"] : []),
    ],
  };
};
