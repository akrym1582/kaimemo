// Separate loopback-only entry. No history fixtures, receipt routes, AI, queue or cron.
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { errors } from "jose";
import { ZodError } from "zod";
import { type Api, origin } from "./identity";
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
  .onError((e, c) =>
    c.json(
      { error: "request rejected" },
      e instanceof HTTPException
        ? e.status
        : e instanceof errors.JOSEError
          ? 401
          : e instanceof ZodError || e instanceof SyntaxError
            ? 400
            : 503,
    ),
  );
export default { fetch: manual.fetch };
