import { mode, owner } from "./mode";
import { workerRequest, workerRoute } from "./worker-route";
import { requireNativeModule } from "expo";
import * as Crypto from "expo-crypto";
import * as vault from "expo-secure-store";
import { Base64 } from "js-base64";
import { z } from "zod";
import { obtain, origin } from "./issuer";

const native = requireNativeModule<{
  key(create: boolean): Promise<{ x: string; y: string; hardware: boolean }>;
  sign(input: string): Promise<string>;
  google(clientId: string, nonce: string): Promise<string>;
}>("KaimemoDevice");

const encode = (data: unknown) => Base64.encodeURI(JSON.stringify(data));
const keyName = "session.refresh";
const session = z.object({
  access: z.string(),
  refresh: z.string().length(43),
  sub: z.string(),
  sid: z.uuid(),
});
type Session = z.infer<typeof session>;
let active: Omit<Session, "refresh"> | undefined;
let pending: Promise<void> | undefined;
export class Denied extends Error {}
export class Missing extends Error {}
export class Conflict extends Error {}
export class Reauthenticate extends Error {}
export async function forget() {
  active = undefined;
  await vault.deleteItemAsync(keyName);
}
async function request(path: string, method: string, body?: unknown, access?: string) {
  const target =
    mode === "regular" || (owner && mode === "preview")
      ? workerRoute(origin, method, path, owner)
      : origin + path;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  {
    const { x, y } = await native.key(false).catch(() => {
      throw new Reauthenticate();
    });
    const ath = access
      ? (
          await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, access, {
            encoding: Crypto.CryptoEncoding.BASE64,
          })
        )
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "")
      : undefined;
    const input = `${encode({ alg: "ES256", typ: "dpop+jwt", jwk: { kty: "EC", crv: "P-256", x, y } })}.${encode({ htm: method, htu: target, jti: Crypto.randomUUID(), iat: Math.floor(Date.now() / 1000), ath })}`;
    headers.DPoP = `${input}.${await native.sign(input)}`;
    if (access) headers.Authorization = `DPoP ${access}`;
  }
  const signal = new AbortController();
  const analysis = owner && method === "POST" && /^\/v1\/families\/[0-9a-f-]{36}\/luna$/.test(path);
  const timeout = setTimeout(() => signal.abort(), analysis ? 35000 : 12000);
  try {
    const options = {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: signal.signal,
    };
    const response =
      mode === "regular" || (owner && mode === "preview")
        ? await workerRequest(origin, path, options, analysis ? sendAnalysis : fetch, owner)
        : await fetch(target, options);
    if (response.status === 401) throw new Reauthenticate();
    if (response.status === 403) throw new Denied();
    if (response.status === 404) throw new Missing();
    if (response.status === 409) throw new Conflict();
    if (!response.ok) throw Error("Unavailable");
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}
async function persist(result: unknown) {
  const { refresh, ...tokens } = session.parse(result);
  await vault.setItemAsync(keyName, refresh, { requireAuthentication: false });
  active = tokens;
}
export async function saved() {
  return !!(await vault.getItemAsync(keyName));
}
export async function login(consent?: "register-v1") {
  await forget();
  await native.key(true);
  const { nonce } = await request("/auth/challenge", "POST");
  const idToken = await obtain(native, nonce);
  await persist(await request("/auth/google", "POST", { idToken, consent }));
}
async function renew() {
  const refresh = await vault.getItemAsync(keyName);
  if (!refresh) throw new Reauthenticate();
  try {
    await native.key(false).catch(() => {
      throw new Reauthenticate();
    });
    await persist(await request("/auth/refresh", "POST", { refresh }));
  } catch (error) {
    if (error instanceof Reauthenticate) await forget();
    throw error;
  }
}
export async function restore() {
  pending ??= renew().finally(() => {
    pending = undefined;
  });
  return pending;
}
export async function api(path: string, method = "GET", body?: unknown) {
  if (!active) await restore();
  const before = active;
  if (!before) throw new Reauthenticate();
  try {
    return await request(`/v1${path}`, method, body, before.access);
  } catch (error) {
    if (!(error instanceof Reauthenticate)) throw error;
    if (before === active) await restore();
    if (owner && path.endsWith("/luna")) throw Error("Confirm again");
    if (!active || before.sid !== active.sid) throw new Reauthenticate();
    return request(`/v1${path}`, method, body, active.access);
  }
}
export function identity() {
  if (!active) throw new Reauthenticate();
  return active.sub;
}

// No session or refresh storage for enrollment. Do not invalidate an existing vault on rejection.
export async function requestAdmission() {
  await native.key(true);
  const { nonce } = z
    .object({ nonce: z.string().regex(/^[\w-]{43}$/) })
    .parse(await request("/enroll/challenge", "POST"));
  const idToken = await obtain(native, nonce);
  return z
    .strictObject({ receipt: z.string().regex(/^[a-f0-9]{32}$/), expires: z.int() })
    .parse(await request("/enroll/request", "POST", { idToken }));
}

// RN NetworkingModule copies XMLHttpRequest.timeout into OkHttp's call
// timeout. Use this transport only after the owner Worker route check.
const sendAnalysis: typeof fetch = (url, options) =>
  new Promise<Response>((resolve, reject) => {
    const req = new XMLHttpRequest();
    const fail = () => reject(Error("Analysis unavailable"));
    req.open("POST", String(url));
    req.timeout = 35000;
    for (const [key, value] of Object.entries(options?.headers as Record<string, string>))
      req.setRequestHeader(key, value);
    req.onerror = req.onabort = req.ontimeout = fail;
    req.onload = () => {
      if (req.status < 200 || req.status >= 300 || (req.responseURL && req.responseURL !== url)) {
        if (req.status === 401 || req.status === 403 || req.status === 409)
          return resolve(new Response(null, { status: req.status }));
        return fail();
      }
      resolve(new Response(req.responseText, { status: req.status }));
    };
    if (options?.signal?.aborted) return fail();
    options?.signal?.addEventListener("abort", () => req.abort(), { once: true });
    req.send(String(options?.body));
  });
