import { mode } from "./mode";
import { samples } from "./samples";
import { expire, confirmScan, updateScan, type EditScan } from "./scans";
import {
  familyNames,
  nameResult,
  snapshot,
  type Operation,
  type ReceiptReview,
} from "@kaimemo/contracts";
import { overlay } from "@kaimemo/domain";
import { bookFile, purgeExcept } from "./database";
import { recordNameCorrections } from "./product-names";
import { drain, type Book } from "./outbox";
import { api, identity, Conflict, Denied, Missing, Reauthenticate, forget } from "./session";

// One writer per mounted ledger. Switching screens waits for the current operation.
export function synchronizer(
  family: string | null,
  display: (b: Book) => void,
  revoked: (failed: boolean) => void,
) {
  const user = family ? identity() : null;
  let closed = false,
    tail = Promise.resolve();
  async function run(
    sync: boolean,
    change?: Operation,
    resolve?: string,
    edit?: EditScan | "resetDemo" | { removeItem: string },
    job?: string,
    finalReview?: ReceiptReview,
  ) {
    if (closed) throw new Error("Ledger closed");
    if (user && identity() !== user) throw new Reauthenticate();
    const file = await bookFile(family);
    const book = file.book;
    function publish() {
      if (!closed) display({ ...book, queue: [...book.queue], conflicts: [...book.conflicts] });
    }
    try {
      if (expire(book, Date.now())) {
        await file.save();
        publish();
      }
      if (edit === "resetDemo") {
        if ((mode !== "demo" && mode !== "offline") || family) throw Error("Not a demo");
        book.rows = mode === "offline" ? [] : samples();
        delete book.batch;
        delete book.scan;
        delete book.flyer;
        delete book.source;
        delete book.originals;
        delete book.productNames;
        delete book.receiptNameHistory;
      } else if (edit && "removeItem" in edit) {
        if ((mode !== "demo" && mode !== "offline") || family) throw Error("Not a demo");
        book.rows = book.rows.filter((r) => r.value.kind !== "item" || r.id !== edit.removeItem);
      } else if (edit) updateScan(book, edit, !!family);
      if (!family && mode === "offline" && book.queue.length) {
        book.rows = overlay(book.rows, book.queue);
        book.queue = [];
      }
      if (job && change) confirmScan(book, change, job, finalReview, !!family);
      else if (change && finalReview)
        book.receiptNameHistory = recordNameCorrections(
          book.receiptNameHistory ?? [],
          change.id,
          change.base + 1,
          finalReview,
        );
      if (resolve) book.conflicts = book.conflicts.filter((c) => c.op !== resolve);
      if (change) {
        if (family) book.queue.push(change);
        else book.rows = overlay(book.rows, [change]);
      }
      if (change || resolve || edit) await file.save();
      publish();
      if (!sync || !family) return;
      const root = `/families/${family}`;
      await drain(
        book,
        async (op) => {
          try {
            await api(`${root}/operations`, "POST", op);
            return "accepted";
          } catch (e) {
            if (e instanceof Conflict) return "conflict";
            throw e;
          }
        },
        async () => {
          await file.save();
          publish();
        },
        () => closed,
      );
      if (closed) return;
      book.rows = snapshot.parse(await api(`${root}/changes`));
      book.awaiting = false;
      await file.save();

      if (closed) return;
      const path = `${root}/product-names`;
      try {
        if (book.nameEdits) {
          const result = nameResult.parse(await api(path, "POST", book.nameEdits));
          book.familyNames = result.dictionary;
          book.nameStatus = result.status;
          delete book.nameEdits;
        } else {
          book.familyNames = familyNames.parse(await api(path));
          if (book.nameStatus === "offline") delete book.nameStatus;
        }
      } catch (error) {
        // Older Workers can still sync the ledger. Never fall back to a shared
        // cache once the authoritative route itself is known to be unavailable.
        if (error instanceof Denied || error instanceof Reauthenticate) throw error;
        if (error instanceof Missing) delete book.familyNames;
        else book.nameStatus = "offline";
      }
      await file.save();
      publish();
    } finally {
      await file.close();
    }
  }
  function submit(
    sync: boolean,
    change?: Operation,
    resolve?: string,
    edit?: EditScan | "resetDemo" | { removeItem: string },
    job?: string,
    finalReview?: ReceiptReview,
  ) {
    const work = tail
      .then(() => run(sync, change, resolve, edit, job, finalReview))
      .catch(async (e) => {
        if (e instanceof Reauthenticate || e instanceof Denied) {
          closed = true;
          let failed = false;
          try {
            if (e instanceof Reauthenticate) {
              await forget();
              await purgeExcept();
            } else if (family) await purgeExcept([], family);
          } catch {
            failed = true;
          }
          revoked(failed);
        }
        throw e;
      });
    tail = work.catch(() => {});
    return work;
  }
  return {
    submit,
    async stop() {
      closed = true;
      await tail;
    },
  };
}
