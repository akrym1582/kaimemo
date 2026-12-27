import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const { publicKey, privateKey } = await generateKeyPair("RS256");
const fake = await generateKeyPair("RS256");
const jwk = await exportJWK(publicKey);
const access = randomBytes(32).toString("base64url");
writeFileSync(
  ".tls/.env.e2e",
  `AI_RETRY_TEST=${process.env.RECEIPT_RETRY ?? "off"}\nAI_TIMEOUT_TEST_JOB=00000000-0000-4000-8000-000000000099\nAI_PROVIDER=synthetic\nAI_JOB_LIMIT=100\nGOOGLE_CLIENT_ID=local-test\nGOOGLE_ANDROID_CLIENT_ID=local-android\nACCESS_KEY=${access}\nLOCAL_TEST_JWK='${JSON.stringify(jwk)}'\n`,
  { mode: 0o600 },
);
// This separate TLS service is the only fake network dependency.
createServer(
  { key: readFileSync(".tls/server.key"), cert: readFileSync(".tls/server.crt") },
  async (req, res) => {
    // The second Android credential request can land at the idle cutoff over adb reverse.
    // End each fixture connection explicitly. Never retry a login or a nonce here.
    res.setHeader("Connection", "close");
    res.on("finish", () => console.log("fixture status", res.statusCode));
    if (req.url === "/probe-reachable" || req.url === "/redirect-trap") {
      console.log(req.url === "/probe-reachable" ? "control" : "trap");
      res.writeHead(204).end();
      return;
    }
    try {
      let body = "";
      for await (const part of req) body += part;
      const { nonce, sub = "sample", fault } = JSON.parse(body);
      if (!/^[\w-]{43}$/.test(nonce) || !["sample", "A", "B", "C", "D"].includes(sub))
        throw Error();
      const idToken = await new SignJWT({
        azp: fault === "missing-azp" ? undefined : fault === "azp" ? "other" : "local-android",
        nonce: fault === "nonce" ? "x".repeat(43) : nonce,
      })
        .setProtectedHeader({ alg: "RS256" })
        .setSubject(sub)
        .setIssuer(fault === "issuer" ? "https://invalid.example" : "https://accounts.google.com")
        .setAudience(
          fault === "multiple"
            ? ["local-test", "other"]
            : fault === "audience"
              ? "other"
              : "local-test",
        )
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
