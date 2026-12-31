import {
  productNames,
  type ProductName,
  type Candidate,
  type ReceiptReview,
  type ReceiptReviewLine,
  type ReceiptNameHistory,
  receiptNameHistory,
} from "../../packages/contracts/index.ts";

type Printed = Pick<ProductName, "shop" | "source" | "unit" | "size">;

// Fold width and spacing only. Keep punctuation, case, numbers and variant labels.
export function printedKey(value: string) {
  return value
    .replace(/[\uFF01-\uFF5E\uFF61-\uFF9F]+/g, (width) => width.normalize("NFKC"))
    .trim()
    .replace(/[ \u3000]+/g, " ");
}
export const samePrint = (a: string, b: string) => printedKey(a) === printedKey(b);
export const printId = (shop: string, source: string) =>
  JSON.stringify([printedKey(shop), printedKey(source)]);

export function findProductName(dict: ProductName[], source: Printed) {
  const id = printId(source.shop, source.source);
  const entry = dict.find((e) => printId(e.shop, e.source) === id);
  if (!entry) return undefined;
  if (entry.unit !== source.unit || entry.size !== source.size) return { ...entry, display: null };
  return entry;
}
export function forgetProductName(dict: ProductName[], row: Pick<ProductName, "shop" | "source">) {
  const id = printId(row.shop, row.source);
  return dict.filter((e) => printId(e.shop, e.source) !== id);
}
export function learnProductNames(dict: ProductName[], review: ReceiptReview) {
  let next = dict;
  for (const line of review.lines) {
    const { sourceName, rememberAt, name, unit, size } = line;
    if (
      !sourceName ||
      !rememberAt ||
      !samePrint(rememberAt, review.shop) ||
      samePrint(name, sourceName)
    )
      continue;
    const entry = { shop: review.shop, source: sourceName, unit, size, display: name };
    if (!productNames.element.safeParse(entry).success) continue;
    const prior = findProductName(next, entry);
    // Conflicting names or specs suppress suggestions until the user removes the rule.
    const repeated =
      review.lines.filter((l) => samePrint(l.sourceName ?? l.name, sourceName)).length > 1;
    next = [
      { ...entry, display: repeated || (prior && prior.display !== name) ? null : name },
      ...forgetProductName(next, entry),
    ].slice(0, 300);
  }
  return next;
}

export function reviewWithSources(candidate: Candidate): ReceiptReview {
  return {
    ...candidate,
    lines: candidate.lines.map((l) => (l.name === "要入力" ? l : { ...l, sourceName: l.name })),
  };
}
export function changePrintShop(review: ReceiptReview, shop: string): ReceiptReview {
  if (samePrint(shop, review.shop)) return { ...review, shop };
  return {
    ...review,
    shop,
    lines: review.lines.map((line) => {
      const { rememberAt, appliedAt, ...other } = line;
      return { ...other, name: appliedAt ? (line.sourceName ?? line.name) : line.name };
    }),
  };
}

// Preserve evidence locally while sending ordinary receipt lines to existing Workers.
export function recordNameCorrections(
  rows: ReceiptNameHistory[],
  id: string,
  review: ReceiptReview,
) {
  const lines = review.lines.flatMap((l) =>
    l.sourceName && !samePrint(l.sourceName, l.name) && l.sourceName !== "要入力"
      ? [{ source: l.sourceName, display: l.name }]
      : [],
  );
  const correction = receiptNameHistory.element.safeParse({ id, lines });
  return correction.success
    ? [correction.data, ...rows.filter((r) => r.id !== id)].slice(0, 1000)
    : rows;
}

export function stripNameTraining(line: ReceiptReviewLine) {
  const { sourceName, rememberAt, appliedAt, ...receipt } = line;
  return receipt;
}
