import { purgeExcept } from "./database";
import { Reauthenticate, saved, restore } from "./session";

// One cold-start rotation. Consume only a status, never credentials or cached family data.
async function check() {
  try {
    if (!(await saved())) return "empty";
    await restore();
    return "ready";
  } catch (error) {
    if (!(error instanceof Reauthenticate)) return "unavailable";
    try {
      await purgeExcept();
      return "expired";
    } catch {
      return "storage";
    }
  }
}
let boot: ReturnType<typeof check> | undefined;
export function startSession() {
  boot ??= check();
}
export async function enterSession() {
  const first = boot;
  boot = undefined;
  return first ?? ((await saved()) ? "ready" : "empty");
}
