import { z } from "zod";
import { oauthPair } from "./preview.ts";

export const regularPins = z
  .strictObject({
    package: z.literal("jp.kaimemo.regular"),
    origin: z
      .string()
      .regex(/^https:\/\/kaimemo-regular\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/),
    web: z.string(),
    android: z.string(),
    sha1: z.string().regex(/^[A-F0-9]{40}$/),
    sha256: z.string().regex(/^[A-F0-9]{64}$/),
  })
  .refine((value) => oauthPair.safeParse(value).success);
export type RegularPins = z.infer<typeof regularPins>;
// Public checkout is disabled. Only the private reviewed copy contains public pins.
export function approvedRegular(): RegularPins | null {
  return null;
}
