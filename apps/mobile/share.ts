import { requireNativeModule } from "expo";
import { AppState } from "react-native";
import { useEffect, useState } from "react";
import { mode } from "./mode";
const receiver = requireNativeModule<{
  shareVersion(): number;
  clearShare(version: number): boolean;
  addListener(event: "onShare", fn: () => void): { remove: () => void };
}>("KaimemoDevice");
export function useShare() {
  const [version, set] = useState(() =>
    mode === "demo" || mode === "offline" ? 0 : receiver.shareVersion(),
  );
  useEffect(() => {
    if (mode === "demo" || mode === "offline") return;
    const check = () => set(receiver.shareVersion());
    const listener = receiver.addListener("onShare", check);
    const app = AppState.addEventListener("change", (s) => {
      if (s === "active") check();
    });
    check();
    return () => {
      listener.remove();
      app.remove();
    };
  }, []);
  return {
    version,
    cancel: () => {
      receiver.clearShare(version);
      set(receiver.shareVersion());
    },
  };
}
