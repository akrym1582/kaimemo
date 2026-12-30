/// <reference types="@cloudflare/vitest-plugin/types" />
import { reset } from "cloudflare:test";
import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { env } from "cloudflare:workers";
import { generateKeyPair, exportJWK, calculateJwkThumbprint, SignJWT } from "jose";
import { interpret } from "@kaimemo/domain";
import { type Bindings, digest, issue } from "./identity";
import release from "./owner";
import * as trial from "./owner-trial";
import * as bounds from "./owner-bound";
import { invoke, submission } from "./luna-provider";
import { ownerCapability } from "./luna-gateway";
import luna from "./luna.sql?raw";
import extra from "./owner.sql?raw";
import { approvedPilot } from "../../packages/contracts/approval";
vi.mock("../../packages/contracts/approval", () => ({ approvedPilot: vi.fn() }));
const pins = {
  package: "jp.kaimemo.preview" as const,
  origin: "https://kaimemo.synthetic.workers.dev",
  web: "123456-syntheticweb.apps.googleusercontent.com",
  android: "123456-syntheticandroid.apps.googleusercontent.com",
  sha1: "A".repeat(40),
  sha256: "B".repeat(64),
};
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAAAAACPAi4CAAAAG0lEQVR4nO3BgQAAAADDoPlT3+AEVQEAAAB8AxBAAAFGOA0dAAAAAElFTkSuQmCC";
const text = [
  "みどりマート",
  "2026/12/26 16:32",
  "牛乳500ml2個400円",
  "値引20円",
  "内税8%",
  "洗剤1個200円",
  "外税10%",
  "合計600円",
];
const receipt = interpret(text);
function azureRecord() {
  const now = Math.floor(Date.now() / 1000);
  return {
    billing: "azure-byok",
    effort: "medium",
    gateway: "kaimemo",
    model: "gpt-6-luna",
    byok: "default",
    requireProviderCredentials: true,
    privacyReviewed: true,
    boundsVerified: true,
    account: "a".repeat(32),
    resource: "synthetic-azure",
    deployment: "gpt-6-luna",
    apiVersion: "2025-04-01-preview",
    versionVerified: true,
    verifiedAt: now,
    expires: now + 600,
    logging: false,
    cache: false,
    retries: false,
    fallbacks: false,
    text: 64000,
    image: 64000,
    inputNanoUsd: 300,
    outputNanoUsd: 900,
    purpose: "owner-v1",
  };
}
function trialRecord() {
  return {
    ...azureRecord(),
    purpose: "owner-trial-v1",
    sku: "global-standard",
    ratesVerified: true,
    gatewayDayNanoUsd: 50000000,
    text: 922000,
    image: 922000,
  };
}
test("trial needs separate consent, a known price ceiling and at most seven days", () => {
  const r = trialRecord();
  assert.equal(trial.trialHold, 280286400);
  assert.equal(trial.remaining, 2777062400);
  for (const patch of [
    { purpose: "owner-v1" },
    { sku: "regional" },
    { sku: "data-zone-standard" },
    { ratesVerified: false },
    { image: 64000 },
    { gatewayDayNanoUsd: 350000000 },
    { expires: r.verifiedAt + 604801 },
    { inputNanoUsd: 600 },
    { outputNanoUsd: 901 },
  ]) {
    assert.equal(ownerCapability(token, JSON.stringify({ ...r, ...patch })), undefined);
  }
});
function chatResponse() {
  return {
    object: "chat.completion",
    model: "gpt-6-luna-2026-09-22",
    choices: [
      {
        index: 0,
        finish_reason: "stop",
        message: { role: "assistant", content: JSON.stringify(receipt) },
      },
    ],
    usage: { prompt_tokens: 200, completion_tokens: 250, total_tokens: 450 },
  };
}

const token = "x".repeat(40);
test("no probe, missing approval, wrong deployment, stale or excessive reservation", () => {
  const record = azureRecord();
  for (const patch of [
    { textHash: "x".repeat(43) },
    { purpose: undefined },
    { deployment: "other" },
    { image: 1 },
    { expires: record.verifiedAt + 8 * 86400 },
    { expires: record.verifiedAt },
    { inputNanoUsd: 400 },
    { logging: true },
    { effort: "low" },
  ])
    assert.equal(ownerCapability(token, JSON.stringify({ ...record, ...patch })), undefined);
  assert.equal(ownerCapability(undefined, JSON.stringify(record)), undefined);
});
test("owner entry: pre-upgrade pilot token, signed DPoP, D1 grant, text/image, budget race and revocation", async () => {
  await reset();
  const DB = (env as Bindings).DB;
  const sid = crypto.randomUUID();
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  const jkt = await calculateJwkThumbprint(jwk);
  await DB.exec(
    [
      "CREATE TABLE pilot(slot,issuer,subject_tag TEXT UNIQUE);",
      "INSERT INTO pilot VALUES(1,'https://accounts.google.com','u');",
      "CREATE TABLE proofs(jkt,jti,expires,PRIMARY KEY(jkt,jti));",
      "CREATE TABLE users(id TEXT,disabled INTEGER);",
      "CREATE TABLE sessions(id TEXT,device TEXT,revoked INTEGER,expires INTEGER);",
      "CREATE TABLE devices(id TEXT,user_id TEXT,revoked INTEGER,jkt TEXT);",
      "CREATE TABLE families(id TEXT,deleting INTEGER,name TEXT);",
      "CREATE TABLE members(family TEXT,user_id TEXT,role TEXT,PRIMARY KEY(family,user_id));",
      "INSERT INTO users VALUES('u',0);",
      "INSERT INTO devices VALUES('d','u',0,'');",
      "INSERT INTO sessions VALUES('s','d',0,unixepoch()+900);",
      "INSERT INTO families VALUES('f',0,'test');",
      "INSERT INTO members VALUES('f','u','member');",
    ].join("\n"),
  );
  await DB.prepare("UPDATE sessions SET id=?").bind(sid).run();
  await DB.prepare("UPDATE devices SET jkt=?").bind(jkt).run();
  const base = {
    DB,
    FAMILY_DB: (env as Bindings).FAMILY_DB,
    PILOT_ONLY: "1",
    GOOGLE_CLIENT_ID: pins.web,
    GOOGLE_ANDROID_CLIENT_ID: pins.android,
    ACCESS_KEY: "z".repeat(43),
  };
  const health = new Request(pins.origin + "/health");
  vi.mocked(approvedPilot).mockReturnValue(null);
  assert.equal((await release.fetch(health, base)).status, 404);
  vi.mocked(approvedPilot).mockReturnValue(pins);
  assert.equal((await release.fetch(health, base)).status, 200);
  const { access } = await issue(base as Bindings, "u", sid, jkt, "unused");
  for (const sql of [luna, extra])
    for (const statement of sql
      .replace(/^--.*$/gm, "")
      .split(";")
      .filter((x: string) => x.trim()))
      await DB.prepare(statement).run();
  await DB.exec(
    [
      "INSERT INTO luna_policy VALUES(1,unixepoch()+900,50000000,50000000,50000000,50000000,500000,4);",
      "INSERT INTO owner_limits VALUES(1,50000000,50000000,50000000);",
    ].join("\n"),
  );
  const conf = { ...base, AIG_RUN_TOKEN: token, OWNER_LUNA_CONFIG: JSON.stringify(azureRecord()) };
  let calls = 0;
  const transport: typeof fetch = async (url, opts) => {
    assert.ok(
      String(url).includes("/kaimemo/azure-openai/synthetic-azure/gpt-6-luna/chat/completions?"),
    );
    const body = JSON.parse(String(opts?.body));
    assert.equal(body.reasoning_effort, "medium");
    const data = body.messages[1].content[0];
    if (calls++ === 0) assert.equal(data.text, JSON.stringify(text));
    else assert.equal(data.image_url.url, "data:image/png;base64," + png);
    if (calls === 3) await DB.exec("DELETE FROM owner_luna;");
    return Response.json(chatResponse());
  };
  vi.stubGlobal("fetch", transport);
  async function call(
    mode: string,
    job = crypto.randomUUID(),
    settings: Parameters<typeof release.fetch>[1] = conf,
    family = "f",
  ) {
    return signed("/v1/families/" + family + "/luna", settings, {
      mode,
      job,
      consent: mode + "-v1",
      ...(mode === "text" ? { text } : { image: png, mime: "image/png" }),
    });
  }
  async function signed(
    path: string,
    settings: Parameters<typeof release.fetch>[1],
    data?: unknown,
  ) {
    const url = pins.origin + path;
    const method = data ? "POST" : "GET";
    const proof = await new SignJWT({
      htm: method,
      htu: url,
      jti: crypto.randomUUID(),
      iat: Math.floor(Date.now() / 1000),
      ath: await digest(access),
    })
      .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
      .sign(privateKey);
    return release.fetch(
      new Request(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: "DPoP " + access,
          DPoP: proof,
        },
        body: JSON.stringify(data),
      }),
      settings,
    );
  }
  try {
    const me = await signed("/v1/me", conf);
    assert.equal(me.status, 200);
    assert.equal(
      (await me.json<{ families: { analysisUntil?: number }[] }>()).families[0].analysisUntil,
      undefined,
    );
    const line = { name: "牛乳", quantity: 1, size: 500, unit: "ml" };
    const purchase = {
      op: crypto.randomUUID(),
      id: crypto.randomUUID(),
      base: 0,
      value: {
        kind: "purchase",
        date: "2026-12-20",
        shop: "テスト店",
        status: "confirmed",
        lines: [{ ...line, yen: 108 }],
        receipt: {
          time: "09:00",
          total: 108,
          lines: [{ ...line, rate: "8", tax: "外税", gross: 100, discount: 0 }],
        },
      },
    };
    const ledger = "/v1/families/f/operations";
    for (let i = 0; i < 2; i++) assert.equal((await signed(ledger, base, purchase)).status, 200);
    assert.equal(
      (
        await signed(ledger, base, {
          ...purchase,
          value: { ...purchase.value, lines: [{ ...line, yen: 109 }] },
        })
      ).status,
      400,
    );
    const rows = await signed("/v1/families/f/changes", base);
    assert.deepEqual(await rows.json(), [{ id: purchase.id, value: purchase.value, version: 1 }]);
    assert.equal((await call("text", undefined, base)).status, 503);
    assert.equal((await call("text", undefined, { ...conf, LOCAL_TEST_JWK: "bad" })).status, 404);
    assert.equal((await call("text", undefined, conf, "other")).status, 403);
    for (const mode of ["text", "image"]) {
      assert.equal(bounds.inputCeiling(mode as "text" | "image"), 922000);
      assert.equal((await call(mode)).status, 503);
    }
    assert.equal(await DB.prepare("SELECT count(*) AS n FROM luna_usage").first("n"), 0);
    // Exercise actual D1 predicates at both midnight boundaries. Freeze
    // only time-of-day for subsequent concurrent requests (CI runs 24/7).
    for (const offset of [0, 32400])
      for (const seconds of [-121, -120, -1, 0, 119, 120]) {
        const clock = 172800 - offset + seconds;
        const query = trial.dayGuard.replaceAll("unixepoch()", String(clock));
        assert.equal(
          await DB.prepare("SELECT " + query + " AS ok").first("ok"),
          Number(seconds < -120 || seconds >= 120),
        );
      }
    vi.spyOn(trial, "trialOpen").mockReturnValue(
      trial
        .trialOpen()
        .replaceAll("unixepoch()%", "43200%")
        .replaceAll("(unixepoch()+32400)%", "(43200+32400)%"),
    );
    const rec = trialRecord();
    const paid = { ...conf, OWNER_LUNA_CONFIG: JSON.stringify(rec) };
    await DB.exec("INSERT INTO owner_luna VALUES('u','f',unixepoch()+900);");
    assert.equal((await call("text", undefined, paid)).status, 409);
    await DB.prepare("INSERT INTO owner_trial VALUES(1,?,?,0)")
      .bind(rec.verifiedAt, rec.expires)
      .run();
    const canSend = async () =>
      (await (await signed("/v1/me", paid)).json<{ families: { analysisUntil?: number }[] }>())
        .families[0].analysisUntil === rec.expires;
    assert.equal(await canSend(), true);
    const poster = {
      mode: "image",
      job: crypto.randomUUID(),
      consent: "flyer-image-v1",
      image: png,
      mime: "image/png",
    };
    const enabled = { ...paid, OWNER_LUNA_CONFIG: JSON.stringify({ ...rec, flyers: true }) };
    const path = "/v1/families/f/luna";
    assert.equal((await signed(path, paid, poster)).status, 403);
    assert.equal((await signed("/v1/families/x/luna", enabled, poster)).status, 403);
    const locate = { ...poster, job: crypto.randomUUID(), consent: "receipt-regions-v1" };
    const split = { ...paid, OWNER_LUNA_CONFIG: JSON.stringify({ ...rec, regions: true }) };
    assert.equal((await signed(path, paid, locate)).status, 403);
    assert.equal((await signed(path, enabled, locate)).status, 403);
    assert.equal((await signed("/v1/families/x/luna", split, locate)).status, 403);
    let tries = 0;
    function latch() {
      let resolve!: () => void;
      const promise = new Promise<void>((done) => {
        resolve = done;
      });
      return { resolve, promise };
    }
    const started = latch(),
      resume = latch();
    vi.stubGlobal("fetch", async (_url: string, opts: RequestInit) => {
      tries++;
      const body = JSON.parse(String(opts.body));
      assert.deepEqual(body.prompt_cache_options, { mode: "explicit" });
      assert.ok(!JSON.stringify(body).includes("prompt_cache_breakpoint"));
      assert.equal(body.max_completion_tokens, 4096);
      assert.equal(body.reasoning_effort, "medium");
      if (tries === 1) {
        started.resolve();
        await resume.promise;
      }
      if (body.response_format.json_schema.name === "flyer") {
        assert.equal(body.messages[1].content[0].image_url.url, "data:image/png;base64," + png);
        const answer = chatResponse();
        answer.choices[0].message.content = JSON.stringify({ products: [] });
        return Response.json(answer);
      }
      if (tries === 4) throw Error("unknown");
      return Response.json(chatResponse());
    });
    const first = crypto.randomUUID();
    const pending = call("text", first, paid);
    await Promise.race([
      started.promise,
      pending.then(() => {
        throw Error("No reservation");
      }),
    ]);
    assert.equal((await call("image", undefined, paid)).status, 409);
    assert.equal(await canSend(), false);
    assert.equal((await signed(path, split, locate)).status, 409);
    assert.equal(
      await DB.prepare("SELECT charged FROM luna_usage").first("charged"),
      trial.trialHold,
    );
    resume.resolve();
    assert.equal((await pending).status, 200);
    assert.equal((await call("text", first, paid)).status, 409);
    assert.equal((await signed(path, enabled, poster)).status, 200);
    assert.equal((await signed(path, enabled, poster)).status, 409);
    assert.equal(tries, 2);
    assert.equal((await call("image", undefined, paid)).status, 200);
    await DB.prepare("DELETE FROM luna_usage WHERE job=?").bind(poster.job).run();
    assert.equal(trial.margin, 5000000);
    await DB.exec("UPDATE luna_usage SET charged=22499999;");
    assert.equal(await canSend(), true);
    await DB.exec("UPDATE luna_usage SET charged=22500000;");
    assert.equal(await canSend(), false);
    assert.equal((await call("text", undefined, paid)).status, 409);
    await DB.exec(
      "UPDATE luna_usage SET created=unixepoch()-86401,charged=1248388001,held=1500000000;",
    );
    assert.equal((await call("text", undefined, paid)).status, 409);
    await DB.exec("UPDATE luna_usage SET charged=1248388000;");
    assert.equal(await canSend(), true);
    await DB.exec("UPDATE luna_usage SET charged=1000;");
    const realMock = globalThis.fetch;
    let detections = 0;
    vi.stubGlobal("fetch", async (_url: string, options: RequestInit) => {
      detections++;
      const payload = JSON.parse(String(options.body));
      assert.equal(payload.response_format.json_schema.name, "receipt_regions");
      assert.equal(payload.model, "gpt-6-luna");
      assert.equal(payload.messages[1].content[0].image_url.url, "data:image/png;base64," + png);
      assert.equal(payload.reasoning_effort, "medium");
      assert.deepEqual(payload.prompt_cache_options, { mode: "explicit" });
      const answer = chatResponse();
      answer.choices[0].message.content = JSON.stringify({
        count: 1,
        uncertain: true,
        boxes: [
          {
            tl: { x: 0, y: 0 },
            tr: { x: 1000, y: 0 },
            br: { x: 1000, y: 1000 },
            bl: { x: 0, y: 1000 },
          },
        ],
      });
      return Response.json(answer);
    });
    assert.equal((await signed(path, split, locate)).status, 200);
    assert.equal((await signed(path, split, locate)).status, 409);
    assert.equal(detections, 1);
    assert.equal(
      await DB.prepare("SELECT held FROM luna_usage WHERE job=?").bind(locate.job).first("held"),
      trial.trialHold,
    );
    vi.stubGlobal("fetch", realMock);
    const last = crypto.randomUUID();
    assert.equal((await call("image", last, paid)).status, 503);
    assert.equal((await call("image", last, paid)).status, 409);
    assert.equal((await call("text", undefined, paid)).status, 409);
    assert.equal(await canSend(), false);
    assert.equal(tries, 4);
    assert.equal(
      await DB.prepare("SELECT charged FROM luna_usage WHERE state='uncertain'").first("charged"),
      trial.trialHold,
    );
    assert.equal((await signed("/v1/families/f/changes", paid)).status, 200);
    // Isolate the old ordinary policy regression.
    await DB.exec("DELETE FROM luna_usage;\nDELETE FROM owner_luna;");
    vi.stubGlobal("fetch", transport);
    vi.spyOn(bounds, "inputCeiling").mockReturnValue(64000);
    assert.equal((await call("text")).status, 409);
    assert.equal(calls, 0);
    await DB.exec("INSERT INTO owner_luna VALUES('u','f',unixepoch()+900);");
    await DB.exec("UPDATE owner_luna SET expires=unixepoch()+29;");
    assert.equal((await call("text")).status, 409);
    await DB.exec("UPDATE owner_luna SET expires=unixepoch()+900;");
    const job = crypto.randomUUID();
    assert.equal((await call("text", job)).status, 200);
    assert.equal((await call("text", job)).status, 409);
    await DB.exec("UPDATE owner_limits SET family_day=23400000;");
    const both = await Promise.all([call("image"), call("image")]);
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 409]);
    assert.equal(calls, 2);
    await DB.exec("UPDATE owner_limits SET family_day=50000000;");
    assert.equal((await call("image")).status, 503);
    assert.equal((await call("image")).status, 409);
    assert.equal(calls, 3);
    assert.equal(
      await DB.prepare(
        "SELECT count(*) AS n FROM luna_usage WHERE state='uncertain' AND held=charged",
      ).first("n"),
      1,
    );
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

test.each(["text", "image"])(
  "owner %s deadline includes response decoding, one attempt only",
  async (mode) => {
    vi.useFakeTimers();
    try {
      const input = submission.parse({
        mode,
        job: crypto.randomUUID(),
        consent: mode + "-v1",
        ...(mode === "text" ? { text } : { image: png, mime: "image/png" }),
      });
      const p = ownerCapability(token, JSON.stringify(azureRecord()));
      assert.ok(p);
      let calls = 0,
        aborted = 0;
      const send = (delay: number) =>
        invoke(
          input,
          async (_id, _input, { signal }) => {
            calls++;
            signal.addEventListener("abort", () => {
              aborted++;
            });
            await new Promise((resolve) => setTimeout(resolve, delay));
            return Response.json(chatResponse());
          },
          "kaimemo",
          64000,
          p.decode,
          true,
        );
      const ok = send(12000);
      await vi.advanceTimersByTimeAsync(12001);
      assert.equal((await ok).review?.total, 600);
      const rejected = assert.rejects(send(26000), /Provider deadline/);
      await vi.advanceTimersByTimeAsync(25001);
      await rejected;
      assert.equal(calls, 2);
      assert.equal(aborted, 1);
    } finally {
      vi.useRealTimers();
    }
  },
);
