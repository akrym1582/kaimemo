import { z } from "zod";

const client = z.string().regex(/^\d{6,}-[a-z0-9]+\.apps\.googleusercontent\.com$/);
export const oauthPair = z
  .object({ android: client, web: client })
  .refine((p) => p.android !== p.web && p.android.split("-")[0] === p.web.split("-")[0]);

export const proposal = z
  .strictObject({
    package: z.literal("jp.kaimemo.preview"),
    origin: z
      .string()
      .regex(/^https:\/\/kaimemo-preview\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/),
    android: client,
    web: client,
    sha1: z.string().regex(/^[A-F0-9]{40}$/),
    sha256: z.string().regex(/^[A-F0-9]{64}$/),
  })
  .refine((p) => oauthPair.safeParse(p).success);
export type PreviewPins = Readonly<z.infer<typeof proposal>>;

// The trust anchor must come from a separate review, never from the proposed environment.
export function checkPins(approved: PreviewPins | null, mobile: unknown, worker: unknown) {
  if (!approved) throw Error("No approved preview");
  const expected = proposal.parse(approved);
  const build = proposal.parse(mobile);
  const service = z
    .strictObject({
      origin: z.literal(expected.origin),
      GOOGLE_CLIENT_ID: z.literal(expected.web),
      GOOGLE_ANDROID_CLIENT_ID: z.literal(expected.android),
    })
    .parse(worker);
  for (const key of Object.keys(expected) as (keyof PreviewPins)[]) {
    if (build[key] !== expected[key]) throw Error("Preview mismatch");
  }
  return Object.freeze({ issuer: service.origin, web: expected.web, android: expected.android });
}
