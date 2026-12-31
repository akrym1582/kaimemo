import type { z } from "zod";
import type {
  Operation,
  Row,
  Scan,
  Flyer,
  ProductName,
  ReceiptNameHistory,
  FamilyNames,
  NameResult,
  nameEdits,
  PendingProductNames,
} from "../../packages/contracts/index.ts";
import { settleNameLearning } from "./shared-product-names.ts";
import { overlay } from "../../packages/domain/index.ts";

export type Book = {
  productNames?: ProductName[];
  familyNames?: FamilyNames;
  pendingProductNames?: PendingProductNames;
  nameEdits?: z.infer<typeof nameEdits>;
  nameStatus?: NameResult["status"] | "offline";
  receiptNameHistory?: ReceiptNameHistory[];
  flyer?: Flyer;
  source?: string;
  scan?: Scan;
  batch?: import("./batch.ts").Draft[];
  originals?: Scan[];
  awaiting?: boolean;
  rows: Row[];
  queue: Operation[];
  conflicts: Operation[];
};

// Only a definitive response moves a change out of the outbox. A lost response
// leaves the original ID intact. Never rebase a dependent edit automatically.
export async function drain(
  book: Book,
  send: (op: Operation) => Promise<"accepted" | "conflict">,
  commit: () => Promise<void>,
  stopped: () => boolean,
) {
  while (book.queue.length && !stopped()) {
    const op = book.queue[0];
    const blocked = book.conflicts.some((c) => c.id === op.id);
    const accepted = !blocked && (await send(op)) === "accepted";
    settleNameLearning(book, op.op, accepted);
    if (!accepted) book.conflicts.push(op);
    else if (!book.rows.some((r) => r.id === op.id && r.version > op.base))
      book.rows = overlay(book.rows, [op]);
    // An acknowledgement may refer to an earlier replay, not the current shared state.
    book.awaiting = true;
    book.queue.shift();
    await commit();
  }
}
