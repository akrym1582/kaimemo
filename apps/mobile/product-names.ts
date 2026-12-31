import {
  productNames,
  mergeProductName,
  samePrint,
  type ProductName,
  type Candidate,
  type Row,
  type ReceiptReview,
  type ReceiptReviewLine,
  type ReceiptNameHistory,
  receiptNameHistory,
} from "../../packages/contracts/index.ts";

export {
  printedKey,
  printId,
  samePrint,
  findProductName,
  forgetProductName,
} from "../../packages/contracts/index.ts";

export function proposals(review: ReceiptReview, generation?: number) {
  return review.lines.flatMap((line) => {
    const { sourceName, rememberAt, name, unit, size, rememberGeneration } = line;
    if (
      !sourceName ||
      !rememberAt ||
      rememberGeneration !== generation ||
      !samePrint(rememberAt, review.shop) ||
      samePrint(name, sourceName)
    )
      return [];
    const repeated =
      review.lines.filter((l) => samePrint(l.sourceName ?? l.name, sourceName)).length > 1;
    const entry = productNames.element.safeParse({
      shop: review.shop,
      source: sourceName,
      unit,
      size,
      display: repeated ? null : name,
    });
    return entry.success ? [entry.data] : [];
  });
}
export function learnProductNames(dict: ProductName[], review: ReceiptReview) {
  return proposals(review).reduce((entries, proposal) => mergeProductName(entries, proposal), dict);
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
      const { rememberAt, rememberGeneration, appliedAt, displayOnly, ...other } = line;
      return {
        ...other,
        name: displayOnly || appliedAt ? (line.sourceName ?? line.name) : line.name,
      };
    }),
  };
}

// Existing Workers require the detailed and summary receipt line names to agree.
// Dictionary-assisted names are only shown on the device that confirmed them.
function sourceIdentity(line: ReceiptReviewLine) {
  return line.rememberAt || line.appliedAt || line.displayOnly
    ? (line.sourceName ?? line.name)
    : line.name;
}

export function recordNameCorrections(
  rows: ReceiptNameHistory[],
  id: string,
  version: number,
  review: ReceiptReview,
) {
  const lines = review.lines.flatMap((l, index) =>
    l.sourceName && !samePrint(l.sourceName, l.name) && l.sourceName !== "要入力"
      ? [{ index, source: l.sourceName, display: l.name }]
      : [],
  );
  const correction = receiptNameHistory.element.safeParse({ id, version, lines });
  return correction.success
    ? [correction.data, ...rows.filter((r) => r.id !== id)].slice(0, 1000)
    : rows.filter((r) => r.id !== id);
}

export function displayedNames(row: Row, history: ReceiptNameHistory | undefined) {
  if (
    !history ||
    history.version !== row.version ||
    row.value.kind !== "purchase" ||
    !row.value.receipt
  )
    return undefined;
  // Version matching prevents applying a label to a line replaced by another device.
  const value = row.value;
  return new Map(
    history.lines
      .filter((l) => value.lines[l.index]?.name === l.source)
      .map(({ index, source, display }) => [index, { source, display }]),
  );
}

export function receiptWireLines(lines: ReceiptReviewLine[], values: number[]) {
  const details = lines.map((line) => {
    const { sourceName, rememberAt, rememberGeneration, appliedAt, displayOnly, ...fields } = line;
    return { ...fields, name: sourceIdentity(line) };
  });
  return {
    details,
    lines: details.map(({ name, size, unit, quantity }, i) => ({
      name,
      size,
      unit,
      quantity,
      yen: values[i],
    })),
  };
}
