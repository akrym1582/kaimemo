const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

function demoEntry(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    const main = app.activity.find((a) => a.$["android:name"] === ".MainActivity");
    main["intent-filter"] = main["intent-filter"].filter((filter) =>
      filter.action.some((a) => a.$["android:name"] === "android.intent.action.MAIN"),
    );
    return cfg;
  });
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
  if (mode === "preview") {
    require("./preview-config.cjs")(process.env);
    throw Error("Family preview disabled pending approval, origin pinning and signing");
  }
  if (!["demo", "e2e", "dev"].includes(mode))
    throw new Error("Specify demo, e2e or dev. Production builds are disabled.");
  return {
    name: `kaimemo ${mode}`,
    slug: "kaimemo",
    version: "0.2.0",
    userInterfaceStyle: "automatic",
    platforms: ["android"],
    android: {
      package: `jp.kaimemo.${mode}`,
      versionCode: 2,
      allowBackup: false,
      intentFilters:
        mode === "demo"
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
        ...(mode === "demo"
          ? [
              "CAMERA",
              "INTERNET",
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
        ...(mode === "demo"
          ? ["com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE"]
          : []),
        "android.permission.RECORD_AUDIO",
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ],
    },
    plugins: [
      "expo-secure-store",
      ["expo-sqlite", { useSQLCipher: true }],
      ["expo-camera", { recordAudioAndroid: false }],
      ...(mode === "demo" ? [demoEntry] : [localTrust]),
      ...(mode === "dev" ? ["expo-dev-client"] : []),
    ],
  };
};
