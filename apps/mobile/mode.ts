import { applicationId } from "expo-application";

// Always select the installed APK, even if a bundler reuses a previous transform.
function installedMode() {
  switch (applicationId) {
    case "jp.kaimemo.preview":
      return "preview";
    case "jp.kaimemo.manual":
      return "manual";
    case "jp.kaimemo.e2e":
      return "e2e";
    case "jp.kaimemo.demo":
      return "demo";
    case "jp.kaimemo.dev":
      return "dev";
    default:
      throw Error("Unrecognized Android build");
  }
}
export const mode = installedMode();
export const manualOnly = mode === "manual" || mode === "preview";
