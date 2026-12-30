import { azureDispatch, azureModel, apiVersion, decodeChat } from "./luna-azure";
import { z } from "zod";
import { model, outputLimit, reasoningEffort, type Dispatch } from "./luna-provider";

// Only for the two pre-reviewed synthetic probes. These are offline operator
// attestations, not credentials or an API for reading gateway settings.
const hash = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const approval = z.strictObject({
  gateway: z.literal("kaimemo"),
  effort: z.literal(reasoningEffort),
  model: z.literal(model),
  billing: z.literal("unified"),
  verifiedAt: z.int().positive(),
  expires: z.int().positive(),
  creditNanoUsd: z.int().min(50000000),
  byok: z.literal(false),
  autoTopUp: z.literal(false),
  logging: z.literal(false),
  cache: z.literal(false),
  retries: z.literal(false),
  fallbacks: z.literal(false),
  zdr: z.literal(true),
  textHash: hash,
  imageHash: hash,
  text: z.int().min(1).max(64000),
  image: z.int().min(1).max(64000),
});
const azure = approval.omit({ creditNanoUsd: true, autoTopUp: true, zdr: true }).extend({
  model: z.literal(azureModel),
  billing: z.literal("azure-byok"),
  byok: z.literal("default"),
  requireProviderCredentials: z.literal(true),
  privacyReviewed: z.literal(true),
  boundsVerified: z.literal(true),
  apiVersion: z.literal(apiVersion),
  versionVerified: z.literal(true),
  account: z.string().regex(/^[a-f0-9]{32}$/),
  resource: z.string().regex(/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/),
  deployment: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/),
  inputNanoUsd: z.int().min(250).max(25000000),
  outputNanoUsd: z.int().min(750).max(25000000),
});
export function approvedProbe(): z.infer<typeof approval> | z.infer<typeof azure> | null {
  return null;
}
// Bound at the higher published long-context rates, including cache writes.
// No assumed discount. Amounts are nanodollars. Never round down.
export function charge(input: number, output: number) {
  return input * 250 + output * 750;
}
export function approvedBinding(
  ai: Pick<Ai, "run"> | undefined,
  record: unknown,
  now = Math.floor(Date.now() / 1000),
) {
  const checked = approval.safeParse(record);
  if (!checked.success || typeof ai?.run !== "function") return;
  const a = checked.data;
  if (
    a.verifiedAt > now ||
    a.expires <= now + 15 ||
    a.expires - a.verifiedAt > 900 ||
    a.textHash === a.imageHash ||
    charge(Math.max(a.text, a.image), outputLimit) >= 25000000
  )
    return;
  // Keep the runtime binding as the receiver. No HTTP client, key, custom URL or fallback.
  const dispatch: Dispatch = (id, input, options) => ai.run(id, input, options);
  return {
    gateway: a.gateway,
    text: a.text,
    image: a.image,
    probe: a,
    dispatch,
    charge,
    decode: undefined,
  };
}

export function approvedAzure(
  token: unknown,
  record: unknown,
  transport: typeof fetch = fetch,
  now = Math.floor(Date.now() / 1000),
) {
  const parsed = azure.safeParse(record);
  if (!parsed.success || typeof token !== "string" || !/^[A-Za-z0-9_-]{32,256}$/.test(token))
    return;
  const a = parsed.data;
  const rate = (input: number, output: number) => input * a.inputNanoUsd + output * a.outputNanoUsd;
  if (
    a.verifiedAt > now ||
    a.expires <= now + 15 ||
    a.expires - a.verifiedAt > 900 ||
    a.textHash === a.imageHash ||
    rate(Math.max(a.text, a.image), outputLimit) >= 25000000
  )
    return;
  return {
    gateway: a.gateway,
    text: a.text,
    image: a.image,
    probe: a,
    dispatch: azureDispatch(a, token, transport),
    charge: rate,
    decode: decodeChat,
  };
}

// Independent of both one-shot probes. A short-lived private operator record
// covers every accepted input, never an estimate supplied by the caller.
const ownerRecord = azure.omit({ textHash: true, imageHash: true }).extend({
  purpose: z.literal("owner-v1"),
  deployment: z.literal(azureModel),
  text: z.literal(64000),
  image: z.literal(64000),
});
const trialRecord = ownerRecord.extend({
  purpose: z.literal("owner-trial-v1"),
  regions: z.literal(true).optional(),
  flyers: z.literal(true).optional(),
  sku: z.literal("global-standard"),
  ratesVerified: z.literal(true),
  gatewayDayNanoUsd: z.literal(50000000),
  text: z.literal(922000),
  image: z.literal(922000),
  inputNanoUsd: z.literal(300),
  outputNanoUsd: z.literal(900),
});
export function ownerCapability(
  token: unknown,
  config: unknown,
  now = Math.floor(Date.now() / 1000),
) {
  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{32,256}$/.test(token) ||
    typeof config !== "string" ||
    config.length > 2048
  )
    return;
  try {
    const a = z.discriminatedUnion("purpose", [ownerRecord, trialRecord]).parse(JSON.parse(config));
    const trial = a.purpose === "owner-trial-v1";
    const rate = (input: number, output: number) =>
      input * a.inputNanoUsd + output * a.outputNanoUsd;
    if (
      a.verifiedAt > now ||
      a.expires <= now + 30 ||
      a.expires - a.verifiedAt > 7 * 86400 ||
      (trial ? rate(a.image, outputLimit) > 300000000 : rate(a.image, outputLimit) >= 25000000)
    )
      return;
    return {
      gateway: a.gateway,
      text: a.text,
      image: a.image,
      ownerExpires: a.expires,
      regions: trial && a.regions === true,
      flyers: trial && a.flyers === true,
      trialStart: trial ? a.verifiedAt : undefined,
      probe: undefined,
      dispatch: azureDispatch(a, token, fetch, trial),
      charge: rate,
      decode: decodeChat,
    };
  } catch {
    return;
  }
}
