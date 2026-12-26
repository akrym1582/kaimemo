import { createServer } from "node:https";
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
const { publicKey, privateKey } = await generateKeyPair("RS256");
const fake = await generateKeyPair("RS256");
const jwk = await exportJWK(publicKey);
const access = randomBytes(32).toString("base64url");
writeFileSync(
  ".tls/.env.e2e",
  `AI_RETRY_TEST=${process.env.RECEIPT_RETRY ?? "off"}\nAI_PROVIDER=synthetic\nAI_JOB_LIMIT=100\nGOOGLE_CLIENT_ID=local-test\nACCESS_KEY=${access}\nLOCAL_TEST_JWK='${JSON.stringify(jwk)}'\n`,
  { mode: 0o600 },
);
// This separate TLS service is the only fake network dependency.
createServer(
  { key: readFileSync(".tls/server.key"), cert: readFileSync(".tls/server.crt") },
  async (req, res) => {
    try {
      let body = "";
      for await (const part of req) body += part;
      const { nonce, sub = "sample", fault } = JSON.parse(body);
      if (!/^[\w-]{43}$/.test(nonce) || !["sample", "A", "B", "C", "D"].includes(sub))
        throw Error();
      const idToken = await new SignJWT({ nonce: fault === "nonce" ? "x".repeat(43) : nonce })
        .setProtectedHeader({ alg: "RS256" })
        .setSubject(sub)
        .setIssuer(fault === "issuer" ? "https://invalid.example" : "https://accounts.google.com")
        .setAudience(fault === "audience" ? "other" : "local-test")
        .setIssuedAt(fault === "iat" ? Math.floor(Date.now() / 1000) + 300 : undefined)
        .setExpirationTime(fault === "expiration" ? 1 : "2m")
        .sign(fault === "signature" ? fake.privateKey : privateKey);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ idToken }));
    } catch {
      res.writeHead(400).end();
    }
  },
).listen(8788, "127.0.0.1");
