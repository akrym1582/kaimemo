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

// yen is the tax-inclusive line total. Keep prices integral until presentation.
const name = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const quantity = z.int().min(1).max(9999);
export const purchase = z.strictObject({
  kind: z.literal("purchase"),
  date: z.iso.date(),
  shop: name,
  status: z.enum(["confirmed", "draft", "cancelled"]),
  lines: z
    .array(
      z.strictObject({
        name,
        quantity,
        yen: z.int().min(0).max(99999999),
        size: z.int().min(1).max(999999).default(1),
        unit: z.enum(["個", "g", "ml"]).default("個"),
      }),
    )
    .min(1)
    .max(50),
});
export const item = z.strictObject({ kind: z.literal("item"), name, quantity, done: z.boolean() });
export const entry = z.discriminatedUnion("kind", [purchase, item]);
export const operation = z.strictObject({
  op: z.uuid(),
  id: z.uuid(),
  base: z.int().nonnegative(),
  value: entry,
});
export const recordSchema = operation
  .pick({ id: true, value: true })
  .extend({ version: z.int().positive() });
export const snapshot = z.array(recordSchema);
export type Purchase = z.infer<typeof purchase>;
export type Entry = z.infer<typeof entry>;
export type Operation = z.infer<typeof operation>;
export type Row = z.infer<typeof recordSchema>;
