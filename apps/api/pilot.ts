// Private deployment template. The public repo always denies requests, including health.
import { Hono } from "hono";
import { approvedPilot } from "../../packages/contracts/approval";
import { type PreviewPins, proposal } from "../../packages/contracts/preview";
import type { Api, Bindings } from "./identity";
import { reject } from "./rejection";
import routes from "./routes";

export { FamilyStore } from "./store";

export function permitted(url: string, env: Bindings, approval: PreviewPins | null) {
  const pins = proposal.safeParse(approval);
  return (
    pins.success &&
    new URL(url).origin === pins.data.origin &&
    env.PILOT_ONLY === "1" &&
    env.GOOGLE_CLIENT_ID === pins.data.web &&
    env.GOOGLE_ANDROID_CLIENT_ID === pins.data.android &&
    !!env.DB &&
    !!env.FAMILY_DB &&
    /^[a-zA-Z0-9_-]{43,}$/.test(env.ACCESS_KEY ?? "") &&
    !Object.keys(env).some(
      (key) => key.startsWith("AI_") || ["LOCAL_TEST_JWK", "MASKED", "TASKS"].includes(key),
    )
  );
}
const pilot = new Hono<Api>()
  .use("*", async (c, next) => {
    if (!permitted(c.req.url, c.env, approvedPilot())) return c.notFound();
    await next();
  })
  .get("/health", (c) => c.json({ ok: true }))
  .route("/", routes)
  .onError(reject);
export default { fetch: pilot.fetch };
