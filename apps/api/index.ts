import {localLuna} from "./luna-local";
import { origin } from "./identity";
import { consume, sweep, receiptRoutes } from "./jobs";
import routes from "./routes";
import { HTTPException } from "hono/http-exception";
import { errors } from "jose";
import { ZodError } from "zod";
export { FamilyStore } from "./store";
import { Hono } from "hono";
import { historySchema } from "@kaimemo/contracts";
import { per100g } from "@kaimemo/domain";

const purchases = [
  { name: "プレーンヨーグルト", yen: 158, grams: 400 },
  { name: "プレーンヨーグルト", yen: 148, grams: 350 },
];
export const app = new Hono()
  .use("*", async (c, next) => {
    const url = new URL(c.req.url);
    if (url.origin !== origin) return c.notFound();
    await next();
  })
  // Loopback entry only. Both ports are reachable to the isolated Android test client.
  .on(["GET", "POST"], "/network-check/:code", async (c) => {
    const code = c.req.param("code");
    if (
      (code !== "302" && code !== "307") ||
      c.req.header("DPoP") !== "fixture-only" ||
      (c.req.method === "POST" && (await c.req.text()) !== "fixture-only")
    )
      return c.notFound();
    return c.redirect("https://127.0.0.1:8788/redirect-trap", code === "302" ? 302 : 307);
  })
  .get("/health", (c) => c.json({ ok: true }))
  .get("/history", (c) =>
    c.json(
      historySchema.parse(
        purchases.map((row) => ({ ...row, per100g: per100g(row.yen, row.grams) })),
      ),
    ),
  )
  .route("/", routes)
  .route("/",localLuna)
  .route("/v1/families/:id/receipts", receiptRoutes)
  .onError((error, c) => {
    const status =
      error instanceof HTTPException
        ? error.status
        : error instanceof errors.JOSEError
          ? 401
          : error instanceof ZodError || error instanceof SyntaxError
            ? 400
            : 503;
    return c.json({ error: "request rejected" }, status);
  });

export default { fetch: app.fetch, queue: consume, scheduled: sweep };
