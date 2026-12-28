import { applicationId, nativeBuildVersion } from "expo-application";

// Always select the installed APK, even if a bundler reuses a previous transform.
function installedMode() {
  switch (applicationId) {
    case "jp.kaimemo.local":
      return "local";
    case "jp.kaimemo.regular":
      return "regular";
    case "jp.kaimemo.preview":
      return "preview";
    case "jp.kaimemo.manual":
      return "manual";
    case "jp.kaimemo.e2e":
      return "e2e";
    case "jp.kaimemo.offline":
      return "offline";
    case "jp.kaimemo.demo":
      return "demo";
    case "jp.kaimemo.dev":
      return "dev";
    default:
      throw Error("Unrecognized Android build");
  }
}
export const mode = installedMode();
export const standalone = mode === "regular" || mode === "local";
export const manualOnly = standalone || mode === "manual" || mode === "preview";
export const owner = (mode === "preview" || mode === "manual") && nativeBuildVersion === "4";
