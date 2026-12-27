import { z } from "zod";
import { model, outputLimit, type Dispatch } from "./luna-provider";

// Only for the two pre-reviewed synthetic probes. These are offline operator
// attestations, not credentials or an API for reading gateway settings.
const hash = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const approval = z.strictObject({
  gateway: z.literal("kaimemo-luna-check"),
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
export function approvedProbe(): z.infer<typeof approval> | null {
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
  return { gateway: a.gateway, text: a.text, image: a.image, probe: a, dispatch };
}
