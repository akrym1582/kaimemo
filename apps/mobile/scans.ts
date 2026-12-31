import { editBatch, limit, type BatchEdit } from "./batch.ts";
import { type FlyerEdit, editFlyer } from "./flyers.ts";
import type {
  Scan,
  Candidate,
  Operation,
  ProductName,
  ReceiptReview,
} from "../../packages/contracts/index.ts";
import { forgetProductName, recordNameCorrections, reviewWithSources } from "./product-names.ts";
import { enqueueNameEdit, saveProductNames } from "./shared-product-names.ts";
import type { Book } from "./outbox.ts";

export type EditScan =
  | { type: "batch"; edit: BatchEdit }
  | FlyerEdit
  | { type: "forgetProductName"; row: Pick<ProductName, "shop" | "source">; generation?: number }
  | { type: "erase"; id: string }
  | { type: "new"; scan: Scan }
  | { type: "discard"; job: string }
  | { type: "result"; job: string; review: Candidate }
  | { type: "edit"; job: string; review: ReceiptReview }
  | { type: "retry"; job: string; next: string; corrected?: string; preparedText?: string };
export function updateScan(book: Book, edit: EditScan, shared = false) {
  if (edit.type === "batch") return editBatch(book, edit.edit, shared);
  if (
    edit.type === "listings" ||
    edit.type === "import" ||
    edit.type === "remove" ||
    edit.type === "page"
  )
    return editFlyer(book, edit);
  if (edit.type === "forgetProductName") {
    if (shared) {
      if (edit.generation === undefined) throw Error("Dictionary unavailable");
      const { shop, source } = edit.row;
      enqueueNameEdit(book, edit.generation, { type: "forget", entry: { shop, source } });
    } else book.productNames = forgetProductName(book.productNames ?? [], edit.row);
    return;
  }
  if (edit.type === "erase") {
    book.originals = book.originals?.filter((o) => o.id !== edit.id);
    return;
  }
  const current = book.scan;
  if (edit.type === "new") {
    if (
      current ||
      book.batch?.length ||
      [...book.rows, ...book.queue, ...book.conflicts].some((r) => r.id === edit.scan.id)
    )
      throw Error("Duplicate");
    book.scan = edit.scan;
    return;
  }
  if (!current || current.job !== edit.job) throw Error("Stale job");
  if (edit.type === "discard") {
    delete book.scan;
    return;
  }
  if (current.split) throw Error("Split required");
  if (edit.type === "retry") {
    if (current.review) throw Error("Already reviewed");
    if (edit.preparedText !== undefined && !current.vision) throw Error("Unexpected image");
    book.scan = {
      ...current,
      ...(edit.preparedText === undefined ? {} : { raw: edit.preparedText, vision: false }),
      job: edit.next,
      corrected: edit.corrected ?? current.corrected,
    };
    return;
  }
  if (edit.type === "result" && current.review) throw Error("Already reviewed");
  book.scan = {
    ...current,
    initial: current.initial ?? (edit.type === "result" ? edit.review : undefined),
    review: edit.type === "result" ? reviewWithSources(edit.review) : edit.review,
  };
}
export function confirmScan(
  book: Book,
  op: Operation,
  job: string,
  finalReview?: ReceiptReview,
  shared = false,
) {
  if (
    !book.scan?.review ||
    book.scan.job !== job ||
    op.id !== book.scan.id ||
    op.base !== 0 ||
    op.value.kind !== "purchase" ||
    op.value.status !== "confirmed" ||
    [...book.rows, ...book.queue, ...book.conflicts].some((r) => r.id === op.id)
  )
    throw Error("Unavailable");
  const confirmed = finalReview ?? book.scan.review;
  saveProductNames(book, confirmed, shared ? op.op : undefined);
  book.receiptNameHistory = recordNameCorrections(
    book.receiptNameHistory ?? [],
    op.id,
    op.base + 1,
    confirmed,
  );
  const { review, corrected, ...original } = book.scan;
  book.originals = [original, ...(book.originals ?? [])].slice(0, limit);
  delete book.scan;
}
export function expire(book: Book, now: number) {
  const before = book.batch?.length;
  book.batch = book.batch?.filter((d) => d.expires > now);
  const timeout = book.flyer && book.flyer.expires <= now;
  if (timeout) {
    delete book.flyer;
    delete book.source;
  }
  const expired = book.scan && book.scan.expires <= now;
  if (expired) delete book.scan;
  const count = book.originals?.length;
  book.originals = book.originals?.filter((o) => o.expires > now);
  return (
    before !== book.batch?.length || !!timeout || !!expired || count !== book.originals?.length
  );
}
