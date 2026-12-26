// Run on a trusted admin host only. Never accept the JWKS or review record from a participant.
import { createHash } from "node:crypto";
import { createLocalJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { proposal } from "../packages/contracts/preview.ts";

const issuer = "https://accounts.google.com";
const review = z.strictObject({
  pins: proposal,
  slot: z.union([z.literal(1), z.literal(2)]),
  issuer: z.literal(issuer),
  sub: z.string().regex(/^[A-Za-z0-9_-]{1,255}$/),
  nonce: z.string().regex(/^[\w-]{43}$/),
  expires: z.int(),
});
export async function admission(record, trustedKeys, token) {
  const verified = review.parse(record);
  const now = Math.floor(Date.now() / 1000);
  if (verified.expires <= now || verified.expires > now + 300) throw Error();
  const keys = z
    .object({
      keys: z
        .array(
          z.object({
            kid: z.string().min(1),
            kty: z.literal("RSA"),
            alg: z.literal("RS256"),
            use: z.literal("sig"),
            n: z.string().min(342),
            e: z.string().min(1),
          }),
        )
        .min(1),
    })
    .parse(trustedKeys);
  const { payload } = await jwtVerify(token, createLocalJWKSet(keys), {
    issuer: [issuer, "accounts.google.com"],
    audience: verified.pins.web,
    algorithms: ["RS256"],
    maxTokenAge: "5m",
    requiredClaims: ["iat", "exp", "sub", "nonce", "azp"],
  });
  if (
    payload.sub !== verified.sub ||
    payload.nonce !== verified.nonce ||
    payload.azp !== verified.pins.android ||
    payload.aud !== verified.pins.web
  )
    throw Error();
  const tag = createHash("sha256").update(`google:${payload.sub}`).digest("base64url");
  // Fail on an occupied slot or duplicate subject. No implicit replacement.
  return `INSERT INTO pilot(slot,issuer,subject_tag) SELECT ${verified.slot},'${issuer}','${tag}' WHERE unixepoch()<${Math.min(verified.expires, payload.exp)};\n`;
}
