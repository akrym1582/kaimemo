import { approvedProbe, approvedBinding, approvedAzure } from "./luna-gateway";
import { lunaRoutes } from "./luna";
import { Hono } from "hono";
import { z } from "zod";
import { approvedRegular, regularPins } from "../../packages/contracts/regular";
import { approvedPilot } from "../../packages/contracts/approval";
import { type Api, type Bindings, releaseOrigin } from "./identity";
import { reject } from "./rejection";
import routes from "./routes";
import { FamilyStore } from "./store";

// Dedicated class and namespace. No pilot alias or shared script_name.
export class RegularStore extends FamilyStore {}
const resources = z.strictObject({
  databaseMarker: z.uuidv4(),
  storeProbe: z.string().regex(/^[a-f0-9]{64}$/),
});
function approvedResources(): z.infer<typeof resources> | null {
  return null;
}
type Environment = {
  AIG_RUN_TOKEN?: string;
  AI?: Pick<Ai, "run">;
  REGULAR_DB: D1Database;
  REGULAR_FAMILIES: DurableObjectNamespace<RegularStore>;
  REGULAR_SESSION_KEY: string;
  REGULAR_WEB_CLIENT: string;
  REGULAR_ANDROID_CLIENT: string;
  REGULAR_SIGNUP: string;
  ENTRY_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
};
// Do not forward the gateway secret to shared authentication or ledger handlers.
const azureProbes = new WeakMap<Bindings, NonNullable<ReturnType<typeof approvedAzure>>>();
const names = [
  "REGULAR_DB",
  "REGULAR_FAMILIES",
  "REGULAR_SESSION_KEY",
  "REGULAR_WEB_CLIENT",
  "REGULAR_ANDROID_CLIENT",
  "REGULAR_SIGNUP",
  "ENTRY_LIMIT",
];
export async function verifiedBindings(
  url: string,
  env: Environment,
  approval: unknown,
  storage: unknown,
) {
  const probe = approvedProbe();
  const pins = regularPins.safeParse(approval),
    expected = resources.safeParse(storage);
  if (
    !pins.success ||
    !expected.success ||
    approvedPilot() ||
    Object.keys(env).some(
      (k) =>
        !names.includes(k) &&
        !(k === "AI" && probe?.billing === "unified" && typeof env.AI?.run === "function") &&
        !(k === "AIG_RUN_TOKEN" && probe?.billing === "azure-byok"),
    ) ||
    names.some((k) => !Object.hasOwn(env, k)) ||
    env.REGULAR_SIGNUP !== "approved-v1" ||
    new URL(url).origin !== pins.data.origin ||
    env.REGULAR_WEB_CLIENT !== pins.data.web ||
    env.REGULAR_ANDROID_CLIENT !== pins.data.android ||
    !/^[a-zA-Z0-9_-]{43}$/.test(env.REGULAR_SESSION_KEY) ||
    typeof env.ENTRY_LIMIT?.limit !== "function"
  )
    return;
  // Namespace-specific ID comparison is local. Never consult family records for this probe.
  if (env.REGULAR_FAMILIES.idFromName("kaimemo-regular-v1").toString() !== expected.data.storeProbe)
    return;
  const marker = await env.REGULAR_DB.withSession("first-primary")
    .prepare(
      "SELECT marker FROM regular_identity WHERE singleton=1 AND NOT EXISTS(SELECT 1 FROM pilot) AND NOT EXISTS(SELECT 1 FROM enrollment)",
    )
    .first<string>("marker");
  if (marker !== expected.data.databaseMarker) return;
  const bindings = {
    [releaseOrigin]: pins.data.origin,
    DB: env.REGULAR_DB,
    AI: env.AI,
    FAMILY_DB: env.REGULAR_FAMILIES,
    GOOGLE_CLIENT_ID: pins.data.web,
    GOOGLE_ANDROID_CLIENT_ID: pins.data.android,
    ACCESS_KEY: env.REGULAR_SESSION_KEY,
  } as Bindings;
  if (probe?.billing === "azure-byok") {
    const capability = approvedAzure(env.AIG_RUN_TOKEN, probe);
    if (capability) azureProbes.set(bindings, capability);
  }
  return bindings;
}
const app = new Hono<Api>()
  .get("/health", (c) => c.json({ ok: true }))
  .route("/", routes)
  .route(
    "/",
    lunaRoutes((env) => {
      if (!env[releaseOrigin] || env.LOCAL_TEST_JWK) return;
      const probe = approvedProbe();
      return probe?.billing === "azure-byok"
        ? azureProbes.get(env)
        : approvedBinding(env.AI, probe);
    }),
  )
  .onError(reject);
export default {
  async fetch(req: Request, env: Environment) {
    try {
      // A fixed key limits the whole small deployment per colo without recording IPs.
      if (req.method === "POST" && !(await env.ENTRY_LIMIT.limit({ key: "writes" })).success)
        return new Response(null, { status: 429 });
      const bindings = await verifiedBindings(req.url, env, approvedRegular(), approvedResources());
      if (bindings) return await app.fetch(req, bindings);
    } catch {
      /* Missing or incompatible resources must not leak details. */
    }
    return new Response(null, { status: 404 });
  },
};
