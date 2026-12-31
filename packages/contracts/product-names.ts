import { z } from "zod";

const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const spec = { unit: z.enum(["個", "g", "ml"]), size: z.int().min(1).max(999999) };
const labelPair = z.strictObject({ shop: label, source: label });
export const productNameLimit = 300;
export const nameEditLimit = 50;
export const productNames = z
  .array(labelPair.extend({ ...spec, display: label.nullable() }))
  .max(productNameLimit);
export type ProductName = z.infer<typeof productNames>[number];

export const familyNames = z.strictObject({
  generation: z.int().nonnegative(),
  entries: productNames,
});
export type FamilyNames = z.infer<typeof familyNames>;
export const nameEdit = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("learn"), entry: productNames.element }),
  z.strictObject({ type: z.literal("forget"), entry: labelPair }),
]);
export type NameEdit = z.infer<typeof nameEdit>;
export const nameEdits = z.strictObject({
  generation: familyNames.shape.generation,
  edits: z.array(nameEdit).min(1).max(nameEditLimit),
});
export const pendingProductNames = z
  .array(
    z.strictObject({
      operation: z.uuid(),
      generation: familyNames.shape.generation,
      entries: productNames.max(nameEditLimit),
    }),
  )
  .max(nameEditLimit);
export type PendingProductNames = z.infer<typeof pendingProductNames>;
export const nameStatus = z.enum(["updated", "stale", "full"]);
export const nameResult = z.strictObject({ status: nameStatus, dictionary: familyNames });
export type NameResult = z.infer<typeof nameResult>;

type LabelPair = z.infer<typeof labelPair>;
type Printed = Pick<ProductName, "shop" | "source" | "unit" | "size">;
// Keep punctuation, digits and case. Only fold width and spacing.
export function printedKey(value: string) {
  return value
    .replace(/[\uFF01-\uFF5E\uFF61-\uFF9F]+/g, (width) => width.normalize("NFKC"))
    .trim()
    .replace(/[ \u3000]+/g, " ");
}
export const samePrint = (a: string, b: string) => printedKey(a) === printedKey(b);
export const printId = (shop: string, source: string) =>
  JSON.stringify([printedKey(shop), printedKey(source)]);
const key = (entry: LabelPair) => printId(entry.shop, entry.source);

export function findProductName(entries: ProductName[], source: Printed) {
  const entry = entries.find((e) => key(e) === key(source));
  if (!entry) return undefined;
  if (entry.size !== source.size || entry.unit !== source.unit) return { ...entry, display: null };
  return entry;
}
export function forgetProductName(entries: ProductName[], row: LabelPair) {
  return entries.filter((e) => key(e) !== key(row));
}
export function mergeProductName(entries: ProductName[], proposal: ProductName) {
  const identity = key(proposal);
  if (entries.some((e) => key(e) === identity)) {
    return entries.map((e) => {
      if (key(e) !== identity) return e;
      return e.display !== proposal.display || e.size !== proposal.size || e.unit !== proposal.unit
        ? { ...e, display: null }
        : e;
    });
  }
  return entries.length === productNameLimit ? entries : [proposal, ...entries];
}

export function applyNameEdits(
  current: FamilyNames,
  change: z.infer<typeof nameEdits>,
): NameResult {
  if (current.generation !== change.generation) return { status: "stale", dictionary: current };
  const forgotten = new Set(
    change.edits.filter((e) => e.type === "forget").map((e) => key(e.entry)),
  );
  let entries = current.entries.filter((e) => !forgotten.has(key(e)));
  let full = false;
  // In the same batch deletion wins, no matter which proposal was queued first.
  for (const edit of change.edits) {
    if (edit.type === "forget" || forgotten.has(key(edit.entry))) continue;
    const next = mergeProductName(entries, edit.entry);
    if (next === entries) full = true;
    entries = next;
  }
  // This family-wide generation is a tombstone without storing a deleted label.
  return {
    status: full ? "full" : "updated",
    dictionary: {
      generation: current.generation + Number(current.entries.some((e) => forgotten.has(key(e)))),
      entries,
    },
  };
}
