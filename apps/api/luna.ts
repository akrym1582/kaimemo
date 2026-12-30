import { trialHold, trialOpen } from "./owner-trial";
import { inputCeiling } from "./owner-bound";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { type Api, digest } from "./identity";
import {
  type Dispatch,
  invoke,
  outputLimit,
  readBounded,
  submission,
  validateInput,
} from "./luna-provider";
import {
  charge,
  type approvedBinding,
  type approvedAzure,
  type ownerCapability,
} from "./luna-gateway";
type Provider =
  | NonNullable<ReturnType<typeof approvedBinding | typeof approvedAzure | typeof ownerCapability>>
  | {
      gateway: "local-simulation";
      dispatch: Dispatch;
      text: number;
      image: number;
      probe?: never;
      charge?: never;
      decode?: never;
    };
const day = "unixepoch('now','+9 hours','start of day','-9 hours')";
const month = "unixepoch('now','+9 hours','start of month','-9 hours')";
const active = `EXISTS(SELECT 1 FROM sessions s JOIN devices d ON s.device=d.id JOIN users u ON u.id=d.user_id
 JOIN members m ON m.user_id=u.id JOIN families f ON f.id=m.family
 WHERE s.id=?1 AND d.id=?2 AND u.id=?3 AND f.id=?4 AND f.deleting=0 AND d.revoked=0 AND u.disabled=0 AND s.revoked=0 AND s.expires>unixepoch())`;
const sum = (since: string, extra = "1", field = "charged") =>
  `COALESCE((SELECT sum(${field}) FROM luna_usage WHERE created>=${since} AND ${extra}),0)`;
const entitlement = (
  seconds: 0 | 30,
) => `EXISTS(SELECT 1 FROM owner_luna o JOIN pilot p ON p.subject_tag=o.actor
 WHERE o.actor=?3 AND o.family=?4 AND p.slot IN(1,2) AND p.issuer='https://accounts.google.com' AND o.expires>unixepoch()+${seconds})`;
const ownerBudget = `AND ?13>unixepoch()+30 AND expires>unixepoch()+30 AND ${entitlement(30)}
 AND EXISTS(SELECT 1 FROM sessions WHERE id=?1 AND expires>unixepoch()+30)
 AND global_day<=50000000 AND global_month<=1550000000
 AND 50000000>=?11+${sum("unixepoch('now','start of day')")}
 AND EXISTS(SELECT 1 FROM owner_limits WHERE id=1
 AND family_day>=?11+${sum(day, "family=?7")}
 AND family_month>=?11+${sum(month, "family=?7")}
 AND lifetime>=?11+${sum("0")})`;
export function lunaRoutes(resolve: (env: Api["Bindings"]) => Provider | undefined) {
  return new Hono<Api>().post("/v1/families/:id/luna", async (c) => {
    const p = resolve(c.env);
    if (!p) throw new HTTPException(503);
    if (
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(c.req.header("Content-Type") ?? "") ||
      c.req.header("Content-Encoding")
    )
      throw new HTTPException(415);
    let data: import("./luna-provider").Submission, bytes: number;
    try {
      data = submission.parse(await readBounded(c.req.raw.body, 430000));
      bytes = await validateInput(data);
    } catch {
      throw new HTTPException(400);
    }
    const db = c.env.DB,
      { sid, device, sub } = c.var.principal,
      family = c.req.param("id");
    const tags = await Promise.all([sub, family, device].map((v) => digest(`luna:${v}`)));
    if (
      data.consent === "flyer-image-v1" &&
      p.gateway !== "local-simulation" &&
      !("flyers" in p && p.flyers === true)
    )
      throw new HTTPException(403);
    if (
      data.consent === "receipt-regions-v1" &&
      p.gateway !== "local-simulation" &&
      !("regions" in p && p.regions === true)
    )
      throw new HTTPException(403);
    const max = p[data.mode];
    if (!Number.isSafeInteger(max) || max <= 0 || max > 10000000) throw new HTTPException(503);
    const owner = "ownerExpires" in p ? p.ownerExpires : undefined;
    if (owner && max < inputCeiling(data.mode)) throw new HTTPException(503);
    const probe = p.probe;
    if (
      probe &&
      (await digest(JSON.stringify(data.mode === "image" ? data.image : data.text))) !==
        (data.mode === "image" ? probe.imageHash : probe.textHash)
    )
      throw new HTTPException(403);
    const rate = p.charge ?? charge;
    const hold = rate(max, outputLimit);
    const valid = [sid, device, sub, family];
    const trial = "trialStart" in p ? p.trialStart : undefined;
    const reserved = trial
      ? await db
          .prepare(`INSERT OR IGNORE INTO luna_usage(job,actor,family,device,mode,bytes,held,charged,state)
 SELECT ?5,?6,?7,?8,?9,?10,?11,?11,'held' FROM owner_trial
 WHERE ${trialOpen()} AND starts=?12 AND expires=?13 AND ?11=${trialHold}
 AND ${active} AND ${entitlement(30)}
 AND EXISTS(SELECT 1 FROM sessions WHERE id=?1 AND expires>unixepoch()+30)`)
          .bind(...valid, data.job, ...tags, data.mode, bytes, hold, trial, owner)
          .run()
      : await db
          .prepare(`INSERT OR IGNORE INTO luna_usage(job,actor,family,device,mode,bytes,held,charged,state)
 SELECT ?5,?6,?7,?8,?9,?10,?11,?11,'held' FROM luna_policy WHERE id=1 AND expires>unixepoch()+15 AND ${active}
 AND (?12=0 OR (?12>unixepoch()+15 AND NOT EXISTS(SELECT 1 FROM luna_usage WHERE mode=?9)
 AND COALESCE((SELECT sum(held) FROM luna_usage),0)+?11<=50000000))
 ${owner ? ownerBudget : ""}
 AND global_day>=?11+${sum(day)} AND global_month>=?11+${sum(month)}
 AND user_day>=?11+${sum(day, "actor=?6")} AND user_month>=?11+${sum(month, "actor=?6")}
 AND bytes_day>=?10+${sum(day, "1", "bytes")}
 AND (?9!='image' OR images_day>(SELECT count(*) FROM luna_usage WHERE mode='image' AND created>=${day}))
 AND (SELECT count(*) FROM luna_usage WHERE created>=unixepoch()-60 AND (actor=?6 OR family=?7 OR device=?8))<12`)
          .bind(
            ...valid,
            data.job,
            ...tags,
            data.mode,
            bytes,
            hold,
            probe?.expires ?? 0,
            ...(owner ? [owner] : []),
          )
          .run();
    if (reserved.meta.changes !== 1) throw new HTTPException(409);
    // An ambiguous response, cancellation or crash leaves the full charge. Never resend.
    try {
      const { review, flyer, regions, input, output } = await invoke(
        data,
        p.dispatch,
        p.gateway,
        max,
        p.decode,
        !!owner,
      );
      const done = await db
        .prepare(
          `UPDATE luna_usage SET state='complete',input=?6,output=?7,charged=?8 WHERE job=?5 AND state='held' AND created>unixepoch()-${owner ? 30 : 15} AND ${active} AND EXISTS(SELECT 1 FROM ${trial ? "owner_trial" : "luna_policy"} WHERE id=1 AND expires>unixepoch() ${trial ? "AND stopped=0 AND starts=?10 AND expires=?9" : ""}) ${owner ? `AND ?9>unixepoch() AND ${entitlement(0)}` : ""}`,
        )
        .bind(
          ...valid,
          data.job,
          input,
          output,
          rate(input, output),
          ...(owner ? [owner] : []),
          ...(trial ? [trial] : []),
        )
        .run();
      if (done.meta.changes !== 1) throw Error("closed");
      return c.json(
        { job: data.job, candidate: regions ?? flyer ?? review },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch {
      await db
        .prepare("UPDATE luna_usage SET state='uncertain' WHERE job=? AND state='held'")
        .bind(data.job)
        .run();
      throw new HTTPException(503);
    }
  });
}
