import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
export const origin = "https://127.0.0.1:8787";
export async function send(url, method, body, headers = {}, status = 200) {
  const response = await fetch(url, {
    method,
    body: body && JSON.stringify(body),
    headers: { ...headers, "Content-Type": "application/json" },
  });
  assert.equal(
    response.status,
    status,
    `${method} ${url} expected ${status} got ${response.status}`,
  );
  if (url === "https://127.0.0.1:8788/") assert.equal(response.headers.get("connection"), "close");
  return response.json();
}
export async function device() {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  let tokens;
  async function call(path, method = "GET", body, status = 200, override = {}, session = tokens) {
    const access = path.startsWith("/v1/") ? session.access : undefined;
    const jwt = await new SignJWT({
      htm: method,
      htu: origin + path,
      jti: randomUUID(),
      iat: Math.floor(Date.now() / 1000),
      ...(access ? { ath: createHash("sha256").update(access).digest("base64url") } : {}),
      ...override,
    })
      .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
      .sign(privateKey);
    return send(
      origin + path,
      method,
      body,
      { DPoP: jwt, ...(access ? { Authorization: `DPoP ${access}` } : {}) },
      status,
    );
  }
  async function login(sub, fault, status = 200, consent) {
    const { nonce } = await call("/auth/challenge", "POST");
    const body = await send("https://127.0.0.1:8788/", "POST", { sub, nonce, fault });
    const result = await call("/auth/google", "POST", { ...body, consent }, status);
    if (status === 200) tokens = result;
    return body;
  }
  async function refresh(old = tokens.refresh, status = 200) {
    const result = await call("/auth/refresh", "POST", { refresh: old }, status);
    if (status === 200) tokens = result;
  }
  return {
    call,
    login,
    refresh,
    get tokens() {
      return tokens;
    },
  };
}
