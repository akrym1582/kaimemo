import {
  forgetProductName,
  mergeProductName,
  nameEditLimit,
  printId,
  type NameEdit,
  type ProductName,
  type ReceiptReview,
} from "../../packages/contracts/index.ts";
import type { Book } from "./outbox.ts";
import { learnProductNames, proposals } from "./product-names.ts";

// No optimistic learning. An offline deletion hides the rule on the initiating
// device immediately; reuse waits for a new generation from the server.
export function visibleProductNames(book: Book, shared: boolean): ProductName[] {
  if (!shared) return book.productNames ?? [];
  let entries = book.familyNames?.entries ?? [];
  for (const edit of book.nameEdits?.edits ?? [])
    if (edit.type === "forget") entries = forgetProductName(entries, edit.entry);
  return entries;
}

export function saveProductNames(book: Book, review: ReceiptReview, operation?: string) {
  if (!operation) {
    book.productNames = learnProductNames(book.productNames ?? [], review);
    return;
  }
  const generation = book.familyNames?.generation;
  if (generation === undefined) return;
  const entries = proposals(review, generation);
  if (entries.length === 0) {
    if (review.lines.some((l) => l.rememberAt && l.rememberGeneration !== generation))
      book.nameStatus = "stale";
    return;
  }
  const pending = book.pendingProductNames ?? [];
  if (pending.length >= nameEditLimit) {
    book.nameStatus = "full";
    return;
  }
  book.pendingProductNames = [...pending, { operation, generation, entries }];
}

// Only a definitive purchase acknowledgement can publish its learning.
// The same SQLCipher save removes the purchase and stages dictionary edits.
export function settleNameLearning(book: Book, operation: string, accepted: boolean) {
  const pending = book.pendingProductNames?.find((change) => change.operation === operation);
  if (!pending) return;
  book.pendingProductNames = book.pendingProductNames?.filter((change) => change !== pending);
  if (accepted)
    for (const entry of pending.entries)
      enqueueNameEdit(book, pending.generation, { type: "learn", entry });
}

export function enqueueNameEdit(book: Book, generation: number, edit: NameEdit) {
  if (
    book.familyNames?.generation !== generation ||
    (book.nameEdits && book.nameEdits.generation !== generation)
  ) {
    book.nameStatus = "stale";
    return;
  }
  const current = book.nameEdits?.edits ?? [];
  const key = printId(edit.entry.shop, edit.entry.source);
  const pending = current.find((e) => printId(e.entry.shop, e.entry.source) === key);
  if (pending?.type === "forget" && edit.type === "learn") {
    book.nameStatus = "stale";
    return;
  }
  const edits = current.filter((e) => e !== pending);
  if (edits.length >= nameEditLimit) {
    book.nameStatus = "full";
    return;
  }
  if (edit.type === "learn" && pending?.type === "learn")
    edits.push({ type: "learn", entry: mergeProductName([pending.entry], edit.entry)[0] });
  else edits.push(edit);
  book.nameEdits = { generation, edits };
  delete book.nameStatus;
}
