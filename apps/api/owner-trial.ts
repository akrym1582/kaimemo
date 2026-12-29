// Nano USD. Shared across all families/users/devices and all ledger history.
// A shared ceiling is also a hard upper bound on any subset (no refunds).
export const trialHold = 922000 * 300 + 4096 * 900;
export const remaining = 5_000_000_000 - 1_942_651_200 - trialHold;
// Reserve a margin in BOTH clocks every day, including the first partial
// day. Prior compatibility calls remain fully reserved in the lifetime cap.
export const margin = 5_000_000;
const dayCap = 350_000_000 - margin;
const stopAt = 50_000_000 - margin;
const daily = (zone: "+0 hours" | "+9 hours", reverse: "-0 hours" | "-9 hours") => {
  const start = `unixepoch('now','${zone}','start of day','${reverse}')`;
  return `(SELECT coalesce(sum(charged),0)<${stopAt} AND coalesce(sum(charged),0)+${trialHold}<=${dayCap}
 AND coalesce(sum(bytes),0)+320000<=20000000 AND count(CASE WHEN mode='image' THEN 1 END)<50
 FROM luna_usage WHERE created>=${start})`;
};
// Never free a lock on a timer. A crashed worker leaves a full hold until
// the operator reconciles it privately with the provider and stops the trial.
export const dayGuard =
  "(unixepoch()%86400 BETWEEN 120 AND 86279 AND (unixepoch()+32400)%86400 BETWEEN 120 AND 86279)";
export const trialOpen =
  () => `${dayGuard} AND id=1 AND stopped=0 AND starts<=unixepoch() AND expires>unixepoch()+30
 AND NOT EXISTS(SELECT 1 FROM luna_usage WHERE state!='complete' OR charged<=0 OR charged>held OR created>unixepoch())
 AND (SELECT coalesce(sum(charged),0) FROM luna_usage)+${trialHold}<=${remaining}
 AND ${daily("+0 hours", "-0 hours")} AND ${daily("+9 hours", "-9 hours")}
 AND (SELECT count(*) FROM luna_usage WHERE created>=unixepoch()-60)<12`;
