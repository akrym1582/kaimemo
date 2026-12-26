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
const yen = z.int().min(0).max(9999999);
export const receiptLine = z.strictObject({
  name,
  quantity,
  size: z.int().positive().max(999999),
  unit: z.enum(["個", "ml", "g"]),
  gross: yen,
  discount: yen,
  rate: z.enum(["8", "10", "?"]),
  tax: z.enum(["内税", "外税", "?"]),
});
export const purchase = z.strictObject({
  kind: z.literal("purchase"),
  receipt: z
    .strictObject({
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      total: yen,
      lines: z.array(receiptLine).min(1).max(50),
    })
    .optional(),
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

// Only complete, known receipt lines are eligible for the synthetic provider.
const permitted =
  /^(?:みどりマート|あおぞら商店|\d{4}[/.-]\d{1,2}[/.-]\d{1,2}(?: \d{2}:\d{2})?|(?:牛乳|ミルク|洗剤|たまご|食パン|玉子|食器用洗剤|りんご|お米)(?:\d{1,4}(?:g|ml))?\d{1,2}個\d{1,5}円|(?:値引|合計)\d{1,6}円|(?:内税|外税)(?:8|10)%)$/u;
export const masked = z.array(z.string().max(50).regex(permitted)).min(1).max(100);
export const jobInput = z.strictObject({ job: z.uuid(), text: masked });
export const candidate = z.strictObject({
  shop: z.string().max(80),
  date: z.string().max(10),
  time: z.string().max(5),
  total: yen.nullable(),
  lines: z.array(receiptLine).max(50),
  confidence: z.enum(["要確認", "低"]),
});
export type Candidate = z.infer<typeof candidate>;
export type ReceiptLine = z.infer<typeof receiptLine>;

export const scanSchema = z.strictObject({
  id: z.uuid(),
  job: z.uuid(),
  raw: z.string().max(12000),
  corrected: z.string().max(12000).optional(),
  image: z.string().max(600000),
  expires: z.int(),
  initial: candidate.optional(),
  review: candidate.optional(),
});
export type Scan = z.infer<typeof scanSchema>;
