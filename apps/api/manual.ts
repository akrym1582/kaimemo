// Separate loopback-only entry. No history fixtures, receipt routes, AI, queue or cron.
import { Hono } from "hono";
import { type Api, origin } from "./identity";
import { reject } from "./rejection";
import routes from "./routes";

export { FamilyStore } from "./store";

const manual = new Hono<Api>()
  .use("*", async (c, next) => {
    if (
      new URL(c.req.url).origin !== origin ||
      c.env.PILOT_ONLY !== "1" ||
      !c.env.LOCAL_TEST_JWK ||
      c.env.GOOGLE_CLIENT_ID !== "local-test" ||
      c.env.GOOGLE_ANDROID_CLIENT_ID !== "local-android" ||
      c.env.MASKED ||
      c.env.TASKS ||
      c.env.AI_PROVIDER
    )
      return c.notFound();
    await next();
  })
  .get("/health", (c) => c.json({ ok: true }))
  .route("/", routes)
  .notFound((c) => c.json({ error: "not found" }, 404))
  .onError(reject);
export default { fetch: manual.fetch };
