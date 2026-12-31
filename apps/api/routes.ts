import { trialOpen } from "./owner-trial";
import { calculate } from "@kaimemo/domain";

import { nameEdits, operation } from "@kaimemo/contracts";
import { bodyLimit } from "hono/body-limit";
import { Hono } from "hono";
import { z } from "zod";
import { HTTPException } from "hono/http-exception";
import {
  type Api,
  authorize,
  ordinary,
  ownerRelease,
  releaseOrigin,
  digest,
  enroll,
  requireAuth,
  login,
  proof,
  now,
  rotate,
  secret,
} from "./identity";

const routes = new Hono<Api>();
routes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});
routes.post("/auth/challenge", async (c) => {
  const jkt = await proof(c);
  const nonce = secret(),
    db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM challenges WHERE expires<=?").bind(now()),
    db
      .prepare("INSERT INTO challenges(hash,expires,jkt) VALUES (?,?,?)")
      .bind(await digest(nonce), now() + 180, jkt),
  ]);
  return c.json({ nonce });
});
routes.post("/enroll/challenge", async (c) => {
  if (c.env.PILOT_ONLY !== "1") return c.notFound();
  const jkt = await proof(c);
  const db = c.env.DB,
    nonce = secret();
  const [, , created] = await db.batch([
    db.prepare("DELETE FROM enrollment WHERE expires<=unixepoch()"),
    db.prepare("DELETE FROM challenges WHERE expires<=unixepoch()"),
    db
      .prepare(`INSERT INTO challenges(hash,expires,jkt,enrollment_id)
    SELECT ?,min(expires,unixepoch()+180),?,window_id FROM enrollment
    WHERE subject_tag IS NULL AND expires>unixepoch()`)
      .bind(await digest(nonce), jkt),
  ]);
  requireAuth(created.meta.changes === 1);
  return c.json({ nonce });
});
routes.post("/enroll/request", async (c) => {
  if (c.env.PILOT_ONLY !== "1") return c.notFound();
  const { idToken } = z.strictObject({ idToken: z.string().max(8192) }).parse(await c.req.json());
  return c.json(await enroll(c, idToken));
});
routes.post("/auth/google", async (c) => {
  const { idToken, consent } = z
    .strictObject({ idToken: z.string().max(8192), consent: z.literal("register-v1").optional() })
    .parse(await c.req.json());
  return c.json(await login(c, idToken, consent));
});
routes.post("/auth/refresh", async (c) => {
  const { refresh } = z.object({ refresh: z.string().length(43) }).parse(await c.req.json());
  return c.json(await rotate(c, refresh));
});
routes.use("/v1/*", async (c, next) => {
  c.set("principal", await authorize(c));
  await next();
});
routes.post("/v1/logout", async (c) => {
  if (!ordinary(c.env) && !c.env[ownerRelease]) return c.notFound();
  const { sid, device } = c.var.principal;
  await c.env.DB.prepare("UPDATE sessions SET revoked=1 WHERE id=? AND device=?")
    .bind(sid, device)
    .run();
  return c.json({ ok: true });
});
routes.get("/v1/me", async (c) => {
  const { sub, device } = c.var.principal;
  const db = c.env.DB;
  const [devices, families] = await db.batch([
    db.prepare("SELECT id FROM devices WHERE user_id=? AND revoked=0").bind(sub),
    db
      .prepare(
        "SELECT f.id,f.name,m.role,f.deleting FROM families f JOIN members m ON m.family=f.id WHERE m.user_id=? AND (f.deleting=0 OR m.role='owner')",
      )
      .bind(sub),
  ]);
  // Only a display hint. Recheck the actual grant and all limits at reservation.
  if (c.env[ownerRelease]?.analysis) {
    try {
      const trial = c.env[ownerRelease]?.trial;
      const granted = await db
        .prepare(
          trial
            ? `SELECT family,expires FROM owner_luna WHERE actor=? AND expires>unixepoch()+30 AND EXISTS(SELECT 1 FROM owner_trial WHERE ${trialOpen()} AND starts=? AND expires=?)`
            : "SELECT family,expires FROM owner_luna WHERE actor=? AND expires>unixepoch()+30 AND EXISTS(SELECT 1 FROM luna_policy WHERE id=1 AND expires>unixepoch()+30) AND EXISTS(SELECT 1 FROM owner_limits WHERE id=1)",
        )
        .bind(sub, ...(trial ? [trial.starts, trial.expires] : []))
        .all<{ family: string; expires: number }>();
      for (const family of families.results as {
        id: string;
        splitUntil?: number;
        flyerUntil?: number;
        analysisUntil?: number;
      }[]) {
        const grant = granted.results.find((g) => g.family === family.id);
        if (grant && trial) {
          family.analysisUntil = Math.min(trial.expires, grant.expires);
          if (c.env[ownerRelease]?.regions) family.splitUntil = family.analysisUntil;
          if (c.env[ownerRelease]?.flyers) family.flyerUntil = family.analysisUntil;
        }
      }
    } catch {
      /* Missing AI schema must not prevent restoration. */
    }
  }
  return c.json({ device, devices: devices.results, families: families.results });
});
routes.delete("/v1/devices/:id", async (c) => {
  const target = c.req.param("id"),
    { sub } = c.var.principal,
    db = c.env.DB;
  const [result] = await db.batch([
    db.prepare("UPDATE devices SET revoked=1 WHERE id=? AND user_id=?").bind(target, sub),
    db
      .prepare(
        "UPDATE sessions SET revoked=1 WHERE device IN (SELECT id FROM devices WHERE id=? AND user_id=?)",
      )
      .bind(target, sub),
  ]);
  if (!result.meta.changes) throw new HTTPException(403);
  return c.json({ ok: true });
});
routes.post("/v1/families", async (c) => {
  const { name } = z.object({ name: z.string().trim().min(1).max(48) }).parse(await c.req.json());
  const id = crypto.randomUUID(),
    db = c.env.DB;
  await db.batch([
    db.prepare("INSERT INTO families(id,name) VALUES(?,?)").bind(id, name),
    db.prepare("INSERT INTO members VALUES(?,?,'owner')").bind(id, c.var.principal.sub),
  ]);
  return c.json({ id });
});
const invitation = z.object({ token: z.string().regex(/^[\w-]{43}$/) });
routes.post("/v1/inspect", async (c) => {
  const { token } = invitation.parse(await c.req.json());
  const family = await c.env.DB.prepare(
    "SELECT f.name,f.id FROM invitations i JOIN families f ON i.family=f.id WHERE f.deleting=0 AND i.hash=? AND i.expires>?",
  )
    .bind(await digest(token), now())
    .first();
  if (!family) throw new HTTPException(403);
  return c.json(family);
});
routes.post("/v1/accept", async (c) => {
  const { token } = invitation.parse(await c.req.json());
  const sub = c.var.principal.sub;
  const accepted =
    await c.env.DB.prepare(`UPDATE invitations SET accepted_by=? WHERE hash=? AND expires>? AND accepted_by IS NULL
 AND family IN (SELECT id FROM families WHERE deleting=0) AND family NOT IN (SELECT family FROM members WHERE user_id=?) RETURNING family`)
      .bind(sub, await digest(token), now(), sub)
      .first();
  if (!accepted) throw new HTTPException(403);
  return c.json(accepted);
});
routes.use("/v1/families/:id/*", async (c, next) => {
  const id = c.req.param("id"),
    { sub, sid } = c.var.principal;
  const member = await c.env.DB.withSession("first-primary")
    .prepare(`SELECT m.role,f.deleting FROM members m JOIN families f ON f.id=m.family
 JOIN users u ON u.id=m.user_id JOIN devices d ON d.user_id=u.id JOIN sessions s ON s.device=d.id
 WHERE m.family=? AND m.user_id=? AND s.id=? AND u.disabled=0 AND d.revoked=0 AND s.revoked=0 AND s.expires>?`)
    .bind(id, sub, sid, now())
    .first<{ role: string; deleting: number }>();
  if (
    !member ||
    (member.deleting &&
      !(member.role === "owner" && c.req.method === "DELETE" && c.req.path.endsWith("/remove"))) ||
    (member.role !== "owner" &&
      c.req.method !== "GET" &&
      !(
        c.req.method === "POST" &&
        (c.req.path.endsWith("/leave") ||
          c.req.path.endsWith("/operations") ||
          /^\/v1\/families\/[^/]+\/product-names$/.test(c.req.path) ||
          /^\/v1\/families\/[^/]+\/luna$/.test(c.req.path) ||
          /^\/v1\/families\/[^/]+\/receipts(?:\/[^/]+\/cancel)?$/.test(c.req.path))
      ))
  )
    throw new HTTPException(403);
  await next();
});
routes.post("/v1/families/:id/invite", async (c) => {
  const token = secret();
  await c.env.DB.prepare("INSERT INTO invitations(hash,family,expires) VALUES(?,?,?)")
    .bind(await digest(token), c.req.param("id"), now() + 600)
    .run();
  return c.json({ token });
});
routes.get("/v1/families/:id/members", async (c) => {
  const data = await c.env.DB.prepare("SELECT user_id,role FROM members WHERE family=?")
    .bind(c.req.param("id"))
    .all();
  return c.json(data.results);
});
routes.delete("/v1/families/:id/members/:user", async (c) => {
  const result = await c.env.DB.prepare(
    "DELETE FROM members WHERE family=? AND user_id=? AND role='member'",
  )
    .bind(c.req.param("id"), c.req.param("user"))
    .run();
  if (!result.meta.changes) throw new HTTPException(403);
  return c.json({ ok: true });
});
routes.post("/v1/families/:id/leave", async (c) => {
  const result = await c.env.DB.prepare(
    "DELETE FROM members WHERE family=? AND user_id=? AND role='member'",
  )
    .bind(c.req.param("id"), c.var.principal.sub)
    .run();
  if (!result.meta.changes) throw new HTTPException(403);
  return c.json({ ok: true });
});
routes.put("/v1/families/:id/registration", async (c) => {
  const label = z
    .string()
    .min(1)
    .max(64)
    .parse((await c.req.json()).label);
  await c.env.FAMILY_DB.getByName(c.req.param("id")).register(label);
  return c.json({ ok: true });
});
routes.get("/v1/families/:id/registration", async (c) => {
  return c.json(await c.env.FAMILY_DB.getByName(c.req.param("id")).read());
});
routes.delete("/v1/families/:id/remove", async (c) => {
  const id = c.req.param("id");
  // Stop new operations before clearing the DO. A failure preserves the owner's retry path.
  await c.env.DB.prepare("UPDATE families SET deleting=1 WHERE id=?").bind(id).run();
  await c.env.FAMILY_DB.getByName(id).erase();
  await c.env.DB.prepare("DELETE FROM families WHERE id=? AND deleting=1").bind(id).run();
  return c.json({ ok: true });
});
routes.get("/v1/families/:id/changes", async (c) =>
  c.json(await c.env.FAMILY_DB.getByName(c.req.param("id")).entries()),
);
routes.get("/v1/families/:id/product-names", async (c) =>
  c.json(await c.env.FAMILY_DB.getByName(c.req.param("id")).productDictionary()),
);
routes.post("/v1/families/:id/product-names", bodyLimit({ maxSize: 60000 }), async (c) => {
  if (c.req.header("Content-Encoding")) throw new HTTPException(415);
  const change = nameEdits.parse(await c.req.json());
  return c.json(await c.env.FAMILY_DB.getByName(c.req.param("id")).editProductDictionary(change));
});
routes.post("/v1/families/:id/operations", async (c) => {
  const change = operation.parse(await c.req.json());
  const v = change.value;
  if (v.kind === "purchase" && v.receipt) {
    if ((c.env.PILOT_ONLY === "1" && !c.env[ownerRelease]) || c.env[releaseOrigin])
      throw new HTTPException(403);
    const { lines, total } = v.receipt,
      checked = calculate(lines);
    if (
      !checked ||
      checked.total !== total ||
      v.lines.length !== lines.length ||
      v.lines.some(
        (line, i) =>
          line.yen !== checked.values[i] ||
          line.name !== lines[i].name ||
          line.unit !== lines[i].unit ||
          line.size !== lines[i].size ||
          line.quantity !== lines[i].quantity,
      )
    )
      throw new HTTPException(400);
  }
  const result = await c.env.FAMILY_DB.getByName(c.req.param("id")).apply(
    c.var.principal.sub,
    change,
  );
  return c.json(result, "error" in result ? 409 : 200);
});

export default routes;
