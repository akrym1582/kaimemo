import { Hono } from "hono";
import { approvedPilot } from "../../packages/contracts/approval";
import { type Api, type Bindings, ownerRelease } from "./identity";
import { inputCeiling } from "./owner-bound";
import { permitted } from "./pilot";
import { reject } from "./rejection";
import routes from "./routes";
import { lunaRoutes } from "./luna";
import { ownerCapability } from "./luna-gateway";

export { FamilyStore } from "./store";
type Environment = Omit<Bindings, "MASKED" | "TASKS"> & {
  OWNER_LUNA_CONFIG?: string;
  AIG_RUN_TOKEN?: string;
};
const capabilities = new WeakMap<Bindings, ReturnType<typeof ownerCapability>>();
const app = new Hono<Api>()
  .get("/health", (c) => c.json({ ok: true }))
  .route("/", routes)
  .route(
    "/",
    lunaRoutes((env) => capabilities.get(env)),
  )
  .onError(reject);

export default {
  async fetch(req: Request, env: Environment) {
    try {
      const { OWNER_LUNA_CONFIG, AIG_RUN_TOKEN, ...rest } = env;
      const bindings = { ...rest, [ownerRelease]: { analysis: false } } as Bindings;
      if (
        !Object.keys(rest).every((key) =>
          [
            "DB",
            "FAMILY_DB",
            "PILOT_ONLY",
            "GOOGLE_CLIENT_ID",
            "GOOGLE_ANDROID_CLIENT_ID",
            "ACCESS_KEY",
          ].includes(key),
        ) ||
        !permitted(req.url, bindings, approvedPilot())
      )
        return new Response(null, { status: 404 });
      if (req.method === "POST" && new URL(req.url).pathname.endsWith("/luna"))
        capabilities.set(bindings, ownerCapability(AIG_RUN_TOKEN, OWNER_LUNA_CONFIG));
      const profile = bindings[ownerRelease];
      if (profile && req.method === "GET" && new URL(req.url).pathname === "/v1/me") {
        const capability = ownerCapability(AIG_RUN_TOKEN, OWNER_LUNA_CONFIG);
        if (capability?.trialStart)
          profile.trial = { starts: capability.trialStart, expires: capability.ownerExpires };
        profile.regions = capability?.regions;
        profile.flyers = capability?.flyers;
        profile.analysis =
          !!capability &&
          inputCeiling("text") <= capability.text &&
          inputCeiling("image") <= capability.image;
      }
      return await app.fetch(req, bindings);
    } catch {
      return new Response(null, { status: 503 });
    }
  },
};
