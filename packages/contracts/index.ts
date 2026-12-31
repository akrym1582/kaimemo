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
  missing: z
    .array(z.string().regex(/^(?:q|sz|gross|discount)\d{1,2}$/))
    .max(200)
    .optional(),
  shop: z.string().max(80),
  date: z.string().max(10),
  time: z.string().max(5),
  total: yen.nullable(),
  lines: z.array(receiptLine).max(50),
  confidence: z.enum(["要確認", "低"]),
});
export type Candidate = z.infer<typeof candidate>;
export type ReceiptLine = z.infer<typeof receiptLine>;

// Only encrypted local drafts carry these fields. Provider and Worker contracts stay unchanged.
export const receiptReviewLine = receiptLine.extend({
  sourceName: name.optional(),
  rememberAt: name.optional(),
  appliedAt: name.optional(),
  displayOnly: z.literal(true).optional(),
});
export const receiptReview = candidate.extend({ lines: z.array(receiptReviewLine).max(50) });
export type ReceiptReview = z.infer<typeof receiptReview>;
export type ReceiptReviewLine = z.infer<typeof receiptReviewLine>;
export const productNames = z
  .array(
    z.strictObject({
      shop: name,
      source: name,
      unit: receiptLine.shape.unit,
      size: receiptLine.shape.size,
      display: name.nullable(),
    }),
  )
  .max(300);
export type ProductName = z.infer<typeof productNames>[number];

export const receiptNameHistory = z
  .array(
    z.strictObject({
      id: z.uuid(),
      version: z.int().positive(),
      lines: z
        .array(z.strictObject({ index: z.int().min(0).max(49), source: name, display: name }))
        .min(1)
        .max(50),
    }),
  )
  .max(1000);
export type ReceiptNameHistory = z.infer<typeof receiptNameHistory>[number];
export const scanSchema = z.strictObject({
  part: z.boolean().optional(),
  split: z.enum(["pending", "attempted"]).optional(),
  deviceOnly: z.boolean().optional(),
  vision: z.boolean().optional(),
  id: z.uuid(),
  job: z.uuid(),
  raw: z.string().max(12000),
  corrected: z.string().max(12000).optional(),
  image: z.string().max(600000),
  expires: z.int(),
  initial: candidate.optional(),
  review: receiptReview.optional(),
});
export type Scan = z.infer<typeof scanSchema>;

// Closed vocabulary for synthetic flyers. No unclassified text, image or URI.
export const adLine = z
  .string()
  .max(42)
  .regex(
    /^(?:みどりマート|あおぞら商店|青空食品|北の牧場|ヨーグルト|牛乳|食パン|たまご|洗剤|ミルク|[1-9]\d{0,3}(?:g|kg|ml|L|個)|税込\d{1,6}円|[1-9]\d?点セット|(?:掲載|開始|終了)\d{4}\/\d\d\/\d\d(?:\d\d:\d\d)?|会員限定|土曜限定|ほかに\d{1,5}円以上|食パン購入必須|[1-9]\d?点まで|条件なし|要確認)$/u,
  );
export const flyerInput = z.strictObject({ flyer: z.array(adLine).min(1).max(36) });
export const offerSchema = z.strictObject({
  shop: z.string().max(30),
  maker: z.string().max(30),
  name: z.string().max(30),
  size: z.int().nonnegative(),
  unit: z.enum(["個", "ml", "g"]),
  yen: z.int().nonnegative(),
  count: z.int().positive(),
  published: z.string(),
  start: z.string(),
  end: z.string(),
  conditions: z.array(adLine),
  unknown: z.boolean(),
});
export type Offer = z.infer<typeof offerSchema>;
// Only printed fields. No model-generated eligibility, savings or links.
const fragment = z.string().max(50);
export const clipping = z.strictObject({
  shop: fragment,
  maker: fragment,
  name: fragment,
  size: z.int().min(0).max(999999),
  unit: z.enum(["g", "ml", "個", "?"]),
  count: z.int().min(0).max(99),
  yen: z.int().min(0).max(9999999),
  start: z.string().max(16),
  end: z.string().max(16),
  weekday: z.enum(["毎日", "月", "火", "水", "木", "金", "土", "日", "?"]),
  terms: z.string().max(100),
  tax: z.enum(["税込", "税別", "?"]),
});
export const flyerResult = z.strictObject({ products: z.array(clipping).max(10) });
export type Clipping = z.infer<typeof clipping>;
const printedAmount = z.string().regex(/^[1-9]\d{0,6}(?:\.\d{1,2})?$/);
export const savedClipping = clipping.extend({
  printedGross: printedAmount.optional(),
  printedNet: printedAmount.optional(),
  dateLabel: z.string().max(20).optional(),
  coupon: z.boolean().optional(),
  member: z.enum(["会員限定", "制限なし", "?"]).optional(),
  maxCount: z.int().min(0).max(9999).optional(),
  minSpend: z.int().min(0).max(9999999).optional(),
  historyName: name.optional(),
  verified: z.boolean(),
  position: z.int().min(0).max(100).optional(),
});
export type Listing = z.infer<typeof savedClipping>;
export const flyerPage = z.strictObject({
  listings: z.array(savedClipping).max(20).optional(),
  revision: z.int().nonnegative().optional(),
  sent: z.boolean().optional(),
  job: z.uuid(),
  state: z.enum(["pending", "failed", "read", "ready", "ended"]),
  text: z.array(adLine).max(36).optional(),
  position: z.int().min(0).max(100).optional(),
  offer: offerSchema.optional(),
});
export const flyerSchema = z.strictObject({
  id: z.uuid(),
  hash: z.string().length(64),
  pdf: z.boolean(),
  expires: z.int(),
  pages: z.array(flyerPage).min(1).max(5),
});
export type Flyer = z.infer<typeof flyerSchema>;

export { resizeRegion, corners, checkedRegions, detection, type Region } from "./regions.ts";
