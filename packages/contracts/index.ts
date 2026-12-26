import { z } from "zod";
export const historySchema = z.array(
  z.object({
    name: z.string().min(1),
    yen: z.int().nonnegative(),
    grams: z.int().positive().nullable(),
    per100g: z.number().nonnegative().nullable(),
  }),
);
export type History = z.infer<typeof historySchema>;
