import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  base64url,
  calculateJwkThumbprint,
  createRemoteJWKSet,
  decodeProtectedHeader,
  importJWK,
  jwtVerify,
  SignJWT,
} from "jose";
import { z } from "zod";
import { approvedPilot } from "../../packages/contracts/approval";
import { oauthPair } from "../../packages/contracts/preview";
import type { FamilyStore } from "./store";

// Only the verified regular entry can set this non-string binding.
export const releaseOrigin = Symbol();
export const ownerRelease = Symbol();
export type Bindings = {
  [ownerRelease]?: {
    analysis: boolean;
    regions?: boolean;
    flyers?: boolean;
    trial?: { starts: number; expires: number };
  };
  [releaseOrigin]?: string;
  DB: D1Database;
  MASKED: R2Bucket;
  TASKS: Queue<{ family: string; job: string; generation: string }>;
  PILOT_ONLY?: string;
  REGULAR_SIGNUP?: string;
  AI?: Pick<Ai, "run">;
  AI_PROVIDER?: string;
  AI_RETRY_TEST?: string;
  AI_TIMEOUT_TEST_JOB?: string;
  AI_JOB_LIMIT?: string;
  FAMILY_DB: DurableObjectNamespace<FamilyStore>;
  ACCESS_KEY: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_ANDROID_CLIENT_ID: string;
  LOCAL_TEST_JWK?: string;
};
export type Principal = { sub: string; sid: string; device: string };
export type Api = { Bindings: Bindings; Variables: { principal: Principal } };
type RequestContext = Context<Api>;
export const origin = "https://127.0.0.1:8787";
function serviceOrigin(env: Bindings) {
  if (env[releaseOrigin]) return env[releaseOrigin];
  if (env.PILOT_ONLY === "1" && !env.LOCAL_TEST_JWK) {
    const approved = approvedPilot();
    requireAuth(approved);
    return approved.origin;
  }
  return origin;
}
export const now = () => Math.floor(Date.now() / 1000);
export const secret = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(value: string) {
  return base64url.encode(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
  );
}
export function requireAuth(condition: unknown): asserts condition {
  if (!condition) throw new HTTPException(401);
}
const google = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const publicKey = z
  .object({
    kty: z.literal("EC"),
    crv: z.literal("P-256"),
    x: z.string().length(43),
    y: z.string().length(43),
  })
  .strict();
const proofClaims = z.object({
  jti: z.string().min(16).max(128),
  iat: z.int(),
  htm: z.string(),
  htu: z.string(),
  ath: z.string().optional(),
});
export async function proof(c: RequestContext, access?: string) {
  const token = c.req.header("DPoP");
  requireAuth(token && token.length < 4096);
  const header = decodeProtectedHeader(token);
  requireAuth(header.typ === "dpop+jwt" && header.alg === "ES256");
  const jwk = publicKey.parse(header.jwk);
  const key = await importJWK(jwk, "ES256");
  const { payload } = await jwtVerify(token, key, { algorithms: ["ES256"] });
  const p = proofClaims.parse(payload);
  const url = new URL(c.req.url);
  const origin = serviceOrigin(c.env);
  requireAuth(
    url.origin === origin &&
      p.htm === c.req.method &&
      p.htu === origin + url.pathname &&
      Math.abs(now() - p.iat) <= 60,
  );
  requireAuth(p.ath === (access ? await digest(access) : undefined));
  const jkt = await calculateJwkThumbprint(jwk);
  const db = c.env.DB;
  const [, result] = await db.batch([
    db.prepare("DELETE FROM proofs WHERE expires < ?").bind(now()),
    db.prepare("INSERT OR IGNORE INTO proofs VALUES (?,?,?)").bind(jkt, p.jti, p.iat + 120),
  ]);
  requireAuth(result.meta.changes === 1);
  return jkt;
}
function signingKey(env: Bindings) {
  requireAuth(env.ACCESS_KEY?.length >= 43);
  return new TextEncoder().encode(env.ACCESS_KEY);
}
export async function issue(env: Bindings, sub: string, sid: string, jkt: string, refresh: string) {
  const access = await new SignJWT({ sid, cnf: { jkt } })
    .setProtectedHeader({ alg: "HS256", typ: "at+jwt" })
    .setIssuer(serviceOrigin(env))
    .setAudience("kaimemo")
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(signingKey(env));
  return { access, refresh, sid, sub };
}
// Both accepted Google issuer spellings map to the same canonical namespace.
// Never infer signup from a missing pilot flag. No public deployment is enabled.
export function ordinary(env: Bindings) {
  if (env[releaseOrigin]) return !env.LOCAL_TEST_JWK && !env.PILOT_ONLY;
  return (
    env.REGULAR_SIGNUP === "local-v1" &&
    env.PILOT_ONLY === undefined &&
    !!env.LOCAL_TEST_JWK &&
    env.GOOGLE_CLIENT_ID === "local-test" &&
    env.GOOGLE_ANDROID_CLIENT_ID === "local-android"
  );
}
function admission(env: Bindings) {
  if (ordinary(env))
    return "SELECT subject_tag FROM registrations WHERE consent='register-v1' AND ?=0";
  requireAuth(env.REGULAR_SIGNUP === undefined);
  return "SELECT subject_tag FROM pilot WHERE issuer='https://accounts.google.com' AND slot<=?";
}
const slots = (env: Bindings) =>
  ordinary(env)
    ? 0
    : env.LOCAL_TEST_JWK && env.GOOGLE_CLIENT_ID === "local-test" && env.PILOT_ONLY !== "1"
      ? 5
      : 2;
export async function authorize(c: RequestContext) {
  const token = c.req.header("Authorization")?.match(/^DPoP ([\w.-]+)$/)?.[1];
  requireAuth(token);
  const { payload } = await jwtVerify(token, signingKey(c.env), {
    algorithms: ["HS256"],
    issuer: serviceOrigin(c.env),
    audience: "kaimemo",
    typ: "at+jwt",
    requiredClaims: ["exp", "iat", "sid", "sub"],
    maxTokenAge: "10m",
  });
  const { sid, sub, cnf } = z
    .object({ sid: z.uuid(), sub: z.string(), cnf: z.object({ jkt: z.string() }) })
    .parse(payload);
  const jkt = await proof(c, token);
  requireAuth(jkt === cnf.jkt);
  const active = await c.env.DB.withSession("first-primary")
    .prepare(`SELECT d.id AS device FROM sessions s
 JOIN devices d ON d.id=s.device JOIN users u ON d.user_id=u.id
 WHERE u.id IN (${admission(c.env)}) AND s.id=? AND d.jkt=? AND u.id=? AND s.revoked=0 AND d.revoked=0 AND u.disabled=0 AND s.expires>?`)
    .bind(slots(c.env), sid, jkt, sub, now())
    .first<{ device: string }>();
  requireAuth(active);
  return { sub, sid, device: active.device };
}
async function verifiedIdentity(c: RequestContext, idToken: string, enrollment: boolean) {
  const jkt = await proof(c);
  const {
    GOOGLE_CLIENT_ID: audience,
    GOOGLE_ANDROID_CLIENT_ID: android,
    LOCAL_TEST_JWK: testKey,
    DB: db,
  } = c.env;
  requireAuth(
    testKey
      ? audience === "local-test" && android === "local-android"
      : oauthPair.safeParse({ web: audience, android }).success,
  );
  const options = {
    algorithms: ["RS256"],
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience,
    requiredClaims: ["nonce", "iat", "exp", "sub", "azp"],
    maxTokenAge: "5m",
  };
  const { payload } = testKey
    ? await jwtVerify(idToken, await importJWK(JSON.parse(testKey), "RS256"), options)
    : await jwtVerify(idToken, google, options);
  const { nonce, sub } = z
    .object({ nonce: z.string().length(43), sub: z.string().min(1).max(255) })
    .parse(payload);
  requireAuth(payload.aud === audience && payload.azp === android);
  const user = await digest(ordinary(c.env) ? `regular:google:${sub}` : `google:${sub}`);
  const result = await db
    .prepare(
      "DELETE FROM challenges WHERE hash=? AND expires>unixepoch() AND jkt=? AND (enrollment_id IS NOT NULL)=? RETURNING enrollment_id",
    )
    .bind(await digest(nonce), jkt, enrollment ? 1 : 0)
    .first<{ enrollment_id: string | null }>();
  requireAuth(result);
  return { user, jkt, window: result.enrollment_id, expires: payload.exp };
}

export async function enroll(c: RequestContext, idToken: string) {
  const { user, window, expires } = await verifiedIdentity(c, idToken, true);
  requireAuth(window && expires && Number.isSafeInteger(expires));
  // A public comparison reference, never accepted as an authorization credential.
  const receipt = crypto.randomUUID().replaceAll("-", "");
  const row =
    await c.env.DB.prepare(`UPDATE enrollment SET subject_tag=?, receipt=?, expires=min(expires,?)
    WHERE window_id=? AND subject_tag IS NULL AND expires>unixepoch() AND ?>unixepoch()
    AND NOT EXISTS(SELECT 1 FROM pilot WHERE subject_tag=? OR slot=enrollment.slot)
    RETURNING expires`)
      .bind(user, receipt, expires, window, expires, user)
      .first<{ expires: number }>();
  requireAuth(row);
  return { receipt, expires: row.expires };
}

export async function login(c: RequestContext, idToken: string, consent?: "register-v1") {
  requireAuth(!consent || ordinary(c.env));
  const { user, jkt } = await verifiedIdentity(c, idToken, false);
  const db = c.env.DB;
  // No users, devices or sessions may be written outside a current grant.
  // Every statement repeats the predicate in one D1 transaction.
  const limit = slots(c.env);
  const sid = crypto.randomUUID(),
    refresh = secret();
  await db
    .batch([
      ...(consent
        ? [
            db
              .prepare(
                "INSERT INTO registrations(subject_tag,consent) VALUES(?,?) ON CONFLICT(subject_tag) DO NOTHING",
              )
              .bind(user, consent),
          ]
        : []),
      db
        .prepare(`INSERT OR IGNORE INTO users(id) ${admission(c.env)} AND subject_tag=?`)
        .bind(limit, user),
      db
        .prepare(
          `INSERT OR IGNORE INTO devices(id,user_id,jkt) SELECT ?,id,? FROM users WHERE id=? AND disabled=0 AND id IN (${admission(c.env)})`,
        )
        .bind(crypto.randomUUID(), jkt, user, limit),
      db
        .prepare(`INSERT INTO sessions(id,device,refresh,expires) SELECT ?,d.id,?,? FROM devices d JOIN users u ON d.user_id=u.id
 WHERE u.id=? AND d.jkt=? AND u.disabled=0 AND d.revoked=0 AND u.id IN (${admission(c.env)})`)
        .bind(sid, await digest(refresh), now() + 90 * 86400, user, jkt, limit),
    ])
    .then((results) => requireAuth(results.at(-1)?.meta.changes === 1));
  return issue(c.env, user, sid, jkt, refresh);
}
export async function rotate(c: RequestContext, old: string) {
  const jkt = await proof(c),
    hash = await digest(old),
    refresh = secret();
  const db = c.env.DB;
  const active = await db
    .prepare(`UPDATE sessions SET refresh=?,expires=${ordinary(c.env) ? "min(expires,?)" : "?"} WHERE refresh=? AND revoked=0 AND expires>?
 AND device IN (SELECT d.id FROM devices d JOIN users u ON d.user_id=u.id WHERE d.jkt=? AND d.revoked=0 AND u.disabled=0 AND u.id IN (${admission(c.env)}))
 RETURNING id,device`)
    .bind(await digest(refresh), now() + 90 * 86400, hash, now(), jkt, slots(c.env))
    .first<{ id: string; device: string }>();
  if (!active) {
    await db
      .prepare(`UPDATE sessions SET revoked=1 WHERE id IN (SELECT sid FROM spent WHERE hash=?)
 AND device IN (SELECT id FROM devices WHERE jkt=?)`)
      .bind(hash, jkt)
      .run();
    throw new HTTPException(401);
  }
  const sub = await db
    .prepare("SELECT user_id FROM devices WHERE id=?")
    .bind(active.device)
    .first<string>("user_id");
  requireAuth(sub);
  return issue(c.env, sub, active.id, jkt, refresh);
}
