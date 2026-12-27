import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { device } from "./device-client.mjs";

function sql(command) {
  return JSON.parse(
    execFileSync(
      "pnpm",
      [
        "--filter",
        "@kaimemo/api",
        "exec",
        "wrangler",
        "d1",
        "execute",
        "DB",
        "--local",
        "--persist-to",
        process.env.SECURITY_STATE,
        "--command",
        command,
        "--json",
      ],
      { encoding: "utf8" },
    ),
  )[0].results;
}
const register = (client, name) => client.login(name, undefined, 200, "register-v1");
test("ordinary consent, duplicate signup, invitation only and session lifecycle", async () => {
  const [a, b, c, other] = await Promise.all([device(), device(), device(), device()]);
  await a.login("A", undefined, 401);
  await a.login("A", undefined, 400, "register-v0");
  for (const fault of [
    "nonce",
    "signature",
    "issuer",
    "audience",
    "missing-azp",
    "azp",
    "expiration",
  ])
    await a.login("A", fault, 401, "register-v1");
  assert.deepEqual(
    sql(
      "SELECT (SELECT count(*) FROM registrations) r,(SELECT count(*) FROM users) u,(SELECT count(*) FROM sessions) s",
    ),
    [{ r: 0, u: 0, s: 0 }],
  );
  const [body] = await Promise.all([register(a, "A"), register(other, "A")]);
  await a.call("/auth/google", "POST", { ...body, consent: "register-v1" }, 401);
  assert.equal(a.tokens.sub, other.tokens.sub);
  assert.deepEqual(
    sql(
      "SELECT (SELECT count(*) FROM registrations) r,(SELECT count(*) FROM users) u,(SELECT count(*) FROM members) m",
    ),
    [{ r: 1, u: 1, m: 0 }],
  );
  const { id } = await a.call("/v1/families", "POST", { name: "private" });
  const root = `/v1/families/${id}`;
  await register(b, "B");
  await register(c, "C");
  assert.deepEqual((await b.call("/v1/me")).families, []);
  await b.call(`${root}/registration`, "GET", undefined, 403);
  await c.call(`${root}/registration`, "PUT", { label: "denied" }, 403);
  const invite = await a.call(`${root}/invite`, "POST");
  await b.call("/v1/accept", "POST", invite);
  await c.call("/v1/accept", "POST", invite, 403);
  await c.call(`${root}/registration`, "GET", undefined, 403);
  assert.equal((await b.call("/v1/me")).families[0].id, id);
  const old = b.tokens.refresh;
  await c.refresh(old, 401);
  sql("UPDATE sessions SET expires=unixepoch()+120");
  await b.refresh();
  assert.equal(sql("SELECT count(*) n FROM sessions WHERE expires>unixepoch()+120")[0].n, 0);
  await b.refresh(old, 401);
  await b.call("/v1/me", "GET", undefined, 401);
  await a.call("/v1/logout", "POST");
  await a.refresh(undefined, 401);
  await a.call("/v1/me", "GET", undefined, 401);
  const me = await other.call("/v1/me");
  await other.call(`/v1/devices/${me.device}`, "DELETE");
  await other.refresh(undefined, 401);
  await other.login("A", undefined, 401, "register-v1");
  sql("UPDATE sessions SET expires=unixepoch()-1");
  await c.refresh(undefined, 401);
  await c.call("/v1/me", "GET", undefined, 401);
});
