import { mode } from "./mode";

if (mode === "preview" || mode === "regular") throw Error("Test issuer forbidden");
export const origin = "https://127.0.0.1:8787";
export async function obtain(
  native: { google(id: string, nonce: string): Promise<string> },
  nonce: string,
) {
  let idToken: string;
  if (mode === "local" || mode === "e2e" || mode === "manual") {
    const response = await fetch("https://127.0.0.1:8788", {
      method: "POST",
      body: JSON.stringify({ nonce, sub: mode === "manual" ? "B" : "sample" }),
    });
    idToken = (await response.json()).idToken;
  } else {
    const id = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID;
    if (mode !== "dev" || !id) throw Error("Google client missing");
    idToken = await native.google(id, nonce);
  }
  return idToken;
}
