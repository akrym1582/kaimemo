import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { jobInput, candidate, masked, offerSchema, flyerInput } from "@kaimemo/contracts";
import { interpret, tokyoMonth, extractOffer } from "@kaimemo/domain";
import { type Api, type Bindings, digest, now } from "./identity";
import { z } from "zod";

const auth = `EXISTS(SELECT 1 FROM sessions s JOIN devices d ON s.device=d.id
 JOIN users u ON u.id=d.user_id JOIN members m ON m.user_id=u.id JOIN families f ON f.id=m.family
 WHERE s.id=receipt_jobs.sid AND d.user_id=receipt_jobs.actor AND f.id=receipt_jobs.family AND f.deleting=0
 AND u.disabled=0 AND d.revoked=0 AND s.revoked=0 AND s.expires>unixepoch())`;
const ref = "family=? AND job=? AND expires>unixepoch()";
const mine = `${ref} AND actor=? AND sid=? AND ${auth}`;
export const receiptRoutes = new Hono<Api>();
interface ReceiptProvider {
  analyze(lines: readonly string[]): Promise<unknown>;
}
// Only this offline test provider is compiled in. No arbitrary endpoint or client override.
function provider(env: Bindings): ReceiptProvider | undefined {
  return env.AI_PROVIDER === "synthetic" &&
    env.GOOGLE_CLIENT_ID === "local-test" &&
    env.LOCAL_TEST_JWK
    ? { analyze: async (lines) => interpret([...lines]) }
    : undefined;
}
receiptRoutes.post("/", async (c) => {
  if (!provider(c.env)) throw new HTTPException(503);
  const limit = z.coerce.number().int().positive().max(1000).parse(c.env.AI_JOB_LIMIT);
  const body = await c.req.json();
  const { job, text } = z
    .union([jobInput, z.strictObject({ job: z.uuid(), text: flyerInput })])
    .parse(body);
  const { sid, sub } = c.var.principal,
    family = z.uuid().parse(c.req.param("id"));
  const prompt = JSON.stringify(text),
    hash = await digest(prompt);
  const month = tokyoMonth(new Date()),
    db = c.env.DB;
  const [insert, check] = await db.batch([
    db
      .prepare(`INSERT OR IGNORE INTO receipt_jobs(family,job,actor,sid,hash,prompt,state,expires,month)
 SELECT m.family,?,m.user_id,s.id,?,?,'queued',?,? FROM members m
 JOIN families f ON f.id=m.family JOIN users u ON u.id=m.user_id
 JOIN devices d ON d.user_id=u.id JOIN sessions s ON s.device=d.id
 WHERE m.family=? AND m.user_id=? AND s.id=? AND s.expires>unixepoch() AND s.revoked=0
 AND d.revoked=0 AND u.disabled=0 AND f.deleting=0 AND NOT EXISTS (SELECT 1 FROM retired_jobs WHERE family=m.family AND job=?) AND COALESCE((SELECT reserved FROM usage WHERE family=? AND month=?),0)<?`)
      .bind(job, hash, prompt, now() + 3600, month, family, sub, sid, job, family, month, limit),
    db
      .prepare(`SELECT hash,state,lease,generation FROM receipt_jobs WHERE ${mine}`)
      .bind(family, job, sub, sid),
  ]);
  const row = check.results[0] as
    | { hash: string; state: string; lease: number; generation: string }
    | undefined;
  if (!row || row.hash !== hash || row.state === "cancelled") throw new HTTPException(409);
  if (row.state === "queued" || (row.state === "running" && Number(row.lease) <= now())) {
    await c.env.TASKS.send({ family, job, generation: row.generation });
  }
  return c.json({ job, created: !!insert.meta.changes });
});
receiptRoutes.get("/:job", async (c) => {
  const { sid, sub } = c.var.principal;
  const row = await c.env.DB.withSession("first-primary")
    .prepare(`SELECT state,answer,attempts FROM receipt_jobs WHERE ${mine}`)
    .bind(c.req.param("id"), c.req.param("job"), sub, sid)
    .first<{ state: string; answer: string | null; attempts: number }>();
  if (!row) throw new HTTPException(404);
  return c.json({
    state: row.state,
    attempts: row.attempts,
    candidate: row.answer ? z.union([candidate, offerSchema]).parse(JSON.parse(row.answer)) : null,
  });
});
receiptRoutes.post("/:job/cancel", async (c) => {
  const { sid, sub } = c.var.principal;
  const result = await c.env.DB.prepare(
    `UPDATE receipt_jobs SET state='cancelled',prompt=NULL,answer=NULL WHERE ${mine}`,
  )
    .bind(c.req.param("id"), c.req.param("job"), sub, sid)
    .run();
  if (!result.meta.changes) throw new HTTPException(404);
  return c.json({ ok: true });
});
type Ticket = { family: string; job: string; generation: string };
async function processTicket(env: Bindings, { family, job, generation }: Ticket) {
  const model = provider(env);
  if (!model) throw Error("Provider disabled");
  const db = env.DB;
  const claim = await db
    .prepare(`UPDATE receipt_jobs SET state='running',lease=unixepoch()+30,attempts=attempts+1 WHERE ${ref} AND generation=? AND ${auth}
 AND attempts<4 AND (state='queued' OR (state='running' AND lease<=unixepoch())) RETURNING prompt,attempts,month`)
    .bind(family, job, generation)
    .first<{ prompt: string; attempts: number; month: string }>();
  if (!claim) return;
  const key = `jobs/${family}/${job}/${generation}/${claim.attempts}`;
  const active = `${ref} AND state='running' AND generation=? AND attempts=? AND ${auth}`;
  const args = [family, job, generation, claim.attempts];
  try {
    await env.MASKED.put(key, claim.prompt);
    const obj = await env.MASKED.get(key);
    if (!obj) throw Error("Retry");
    const input = z.union([masked, flyerInput]).parse(await obj.json());
    const usage = await db
      .prepare(
        `UPDATE usage SET calls=calls+1,input_chars=input_chars+? WHERE family=? AND month=? AND EXISTS(SELECT 1 FROM receipt_jobs WHERE ${active})`,
      )
      .bind(claim.prompt.length, family, claim.month, ...args)
      .run();
    if (!usage.meta.changes) return;
    // A provider failure is injected only in isolated tests by a server setting.
    if (env.AI_RETRY_TEST === "once" && claim.attempts === 1) throw Error("Retry");
    const started = Date.now();
    const answer = JSON.stringify(
      Array.isArray(input)
        ? candidate.parse(await model.analyze(input))
        : offerSchema.parse(extractOffer(input.flyer)),
    );
    await db.batch([
      db
        .prepare(
          `UPDATE usage SET elapsed_ms=elapsed_ms+?,output_chars=output_chars+? WHERE family=? AND month=?`,
        )
        .bind(Date.now() - started, answer.length, family, claim.month),
      db
        .prepare(`UPDATE receipt_jobs SET answer=?,prompt=NULL,state='review' WHERE ${active}`)
        .bind(answer, ...args),
    ]);
  } catch {
    await db
      .prepare(
        `UPDATE receipt_jobs SET state=CASE WHEN attempts>=4 THEN 'failed' ELSE 'queued' END,lease=0 WHERE ${active}`,
      )
      .bind(...args)
      .run();
    throw Error("Receipt job unavailable");
  } finally {
    await env.MASKED.delete(key);
  }
}
export async function consume(batch: MessageBatch<Ticket>, env: Bindings) {
  for (const message of batch.messages) {
    try {
      await processTicket(env, message.body);
      message.ack();
    } catch {
      message.retry({ delaySeconds: 2 });
    }
  }
}
export async function sweep(_controller: ScheduledController, env: Bindings) {
  await env.DB.prepare("DELETE FROM receipt_jobs WHERE expires<=unixepoch()").run();
  await env.DB.prepare(
    "UPDATE receipt_jobs SET state='failed',prompt=NULL WHERE state='running' AND attempts>=4 AND lease<=unixepoch()",
  ).run();
  const pending = await env.DB.prepare(
    `SELECT family,job,generation FROM receipt_jobs WHERE (state='queued' OR (state='running' AND lease<=unixepoch())) AND ${auth} LIMIT 100`,
  ).all<Ticket>();
  for (const row of pending.results) await env.TASKS.send(row);
  let cursor: string | undefined;
  do {
    const files: R2Objects = await env.MASKED.list({ prefix: "jobs/", cursor });
    cursor = files.truncated ? files.cursor : undefined;
    for (const file of files.objects)
      if (file.uploaded.getTime() < Date.now() - 3600000) await env.MASKED.delete(file.key);
  } while (cursor);
}
