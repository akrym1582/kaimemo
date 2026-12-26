// Conservative trial envelope, not a provider price. Every attempt keeps its full hold.
const period = "strftime('%Y-%m','now','+9 hours')";
const ceiling = 25000000;
export const policyOpen = "EXISTS (SELECT 1 FROM trial_policy WHERE id=1 AND enabled=1)";
export async function reserveTrial(
  db: D1Database,
  generation: string,
  attempt: number,
  tag: string,
  active: string,
  params: (number | string)[],
) {
  // SQLite serializes this INSERT ... SELECT with concurrent reservations. Never
  // use a cached balance, client timestamp, or cost supplied by the caller.
  const result = await db
    .prepare(`INSERT INTO trial_attempts(generation,attempt,family_tag,month,reserved,state,input_chars)
 SELECT generation,attempts,?1,${period},${ceiling},'held',length(prompt)
 FROM receipt_jobs WHERE lease>unixepoch() AND ${active}
 AND EXISTS (SELECT 1 FROM trial_policy WHERE id=1 AND enabled=1
 AND total_cap >= ${ceiling} + COALESCE((SELECT sum(reserved) FROM trial_attempts WHERE month=${period}),0)
 AND family_cap >= ${ceiling} + COALESCE((SELECT sum(reserved) FROM trial_attempts WHERE month=${period} AND family_tag=?1),0)
 AND attempt_cap > (SELECT count(*) FROM trial_attempts WHERE month=${period} AND family_tag=?1))
 ON CONFLICT DO NOTHING`)
    .bind(tag, ...params)
    .run();
  if (result.meta.changes !== 1) return false;
  return {
    finish: (
      state: "complete" | "retryable" | "uncertain",
      output: number | null,
      elapsed: number,
    ) =>
      db
        .prepare(
          "UPDATE trial_attempts SET state=?,output_chars=?,elapsed_ms=? WHERE generation=? AND attempt=? AND state='held'",
        )
        .bind(state, output, elapsed, generation, attempt),
  };
}

// Cancellation is best effort. An ambiguous outcome is never an automatic retry.
export async function bounded<T>(invoke: (signal: AbortSignal) => Promise<T>, ms = 10000) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(Error("Provider deadline"));
          controller.abort();
        }, ms);
      }),
      invoke(controller.signal),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
