import { test } from "node:test";
import assert from "node:assert/strict";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { admission } from "./admission.mjs";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

test("offline admin grant requires a trusted signature, matching review, nonce, slot and both clients", async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const keys = {
    keys: [{ ...(await exportJWK(publicKey)), alg: "RS256", kid: "fake", use: "sig" }],
  };
  const pins = {
    package: "jp.kaimemo.preview",
    origin: "https://kaimemo-preview.synthetic.workers.dev",
    sha1: "A".repeat(40),
    sha256: "B".repeat(64),
    android: "123456-android.apps.googleusercontent.com",
    web: "123456-web.apps.googleusercontent.com",
  };
  const record = {
    issuer: "https://accounts.google.com",
    sub: "A",
    slot: 1,
    nonce: "N".repeat(43),
    expires: Math.floor(Date.now() / 1000) + 120,
    pins,
  };
  const claims = {
    iss: record.issuer,
    sub: record.sub,
    aud: pins.web,
    azp: pins.android,
    nonce: record.nonce,
  };
  const sign = (changes = {}) =>
    new SignJWT({ ...claims, ...changes })
      .setProtectedHeader({ kid: "fake", alg: "RS256" })
      .setIssuedAt()
      .setExpirationTime("2m")
      .sign(privateKey);
  const token = await sign();
  const sql = await admission(record, keys, token);
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE sessions(revoked INTEGER);CREATE TABLE devices(id TEXT,user_id TEXT);" +
      readFileSync("apps/api/migrations/0005_pilot.sql", "utf8"),
  );
  db.exec(sql);
  const tag = db.prepare("SELECT subject_tag FROM pilot").get().subject_tag;
  assert.ok(
    execFileSync(process.execPath, ["scripts/pilot-fixtures.mjs", "pair"], {
      encoding: "utf8",
    }).includes(tag),
  );
  assert.throws(() => db.exec(sql));
  db.exec(sql.replace(/unixepoch\(\)<\d+/, "unixepoch()<0"));
  assert.equal(db.prepare("SELECT count(*) AS n FROM pilot").get().n, 1);
  db.close();
  for (const change of [
    { slot: 3 },
    { sub: "B" },
    { sub: "a@b.com" },
    { email: "a@b.com" },
    { expires: 1 },
    { issuer: "other" },
  ])
    await assert.rejects(admission({ ...record, ...change }, keys, token));
  for (const change of [
    { iss: "other" },
    { nonce: "bad" },
    { sub: "C" },
    { azp: pins.web },
    { azp: undefined },
    { aud: [pins.web] },
    { aud: pins.android },
  ])
    await assert.rejects(admission(record, keys, await sign(change)));
  const wrong = await generateKeyPair("RS256");
  await assert.rejects(
    admission(
      record,
      { keys: [{ ...keys.keys[0], ...(await exportJWK(wrong.publicKey)) }] },
      token,
    ),
  );
});
