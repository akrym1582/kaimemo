import {
  operation,
  purchase,
  scanSchema,
  type Candidate,
  type ReceiptReview,
  type Scan,
} from "../../packages/contracts/index.ts";
import { amount, productKey, overlay } from "../../packages/domain/index.ts";
import { calculate } from "../../packages/domain/receipt.ts";
import {
  learnProductNames,
  recordNameCorrections,
  stripNameTraining,
  reviewWithSources,
} from "./product-names.ts";
import { z } from "zod";
import type { Book } from "./outbox.ts";

export const limit = 10;
export const draftSchema = scanSchema.extend({
  state: z.enum(["waiting", "failed", "review", "checked"]),
});
export type Draft = z.infer<typeof draftSchema>;
export type BatchEdit =
  | { type: "partition"; job: string }
  | { type: "attempt"; job: string }
  | { type: "divide"; job: string; children: Scan[] }
  | { type: "append"; scan: Scan }
  | { type: "cancelDraft" | "failed" | "uncheck"; job: string }
  | { type: "replace"; job: string; next: string; corrected?: string; preparedText?: string }
  | { type: "candidate"; job: string; review: Candidate }
  | { type: "amend" | "check"; job: string; review: ReceiptReview }
  | { type: "register"; jobs: string[] };

export function verified(v: ReceiptReview) {
  if (v.missing?.length || v.lines.some((l) => l.name === "要入力")) throw Error("Incomplete");
  const computed = calculate(v.lines);
  if (!computed || computed.total !== v.total) throw Error("Mismatch");
  return purchase.parse({
    kind: "purchase",
    status: "confirmed",
    shop: v.shop,
    date: v.date,
    receipt: { time: v.time, total: v.total, lines: v.lines.map(stripNameTraining) },
    lines: v.lines.map(({ name, size, unit, quantity }, i) => ({
      name,
      size,
      unit,
      quantity,
      yen: computed.values[i],
    })),
  });
}

export function editBatch(book: Book, edit: BatchEdit) {
  const drafts = book.batch ?? [];
  const existing = [...book.rows, ...book.queue, ...book.conflicts];
  if (edit.type === "partition" || edit.type === "attempt" || edit.type === "divide") {
    const parent = book.scan ?? drafts.find((d) => d.job === edit.job);
    if (!parent || parent.job !== edit.job || parent.review || parent.expires <= Date.now())
      throw Error("Stale job");
    if (edit.type === "partition") {
      if (parent.split) throw Error("Already splitting");
      parent.split = "pending";
      return;
    }
    if (!parent.split) throw Error("Not splitting");
    if (edit.type === "attempt") {
      if (parent.split !== "pending" || parent.deviceOnly) throw Error("Already attempted");
      parent.split = "attempted";
      return;
    }
    const keep = drafts.filter((d) => d.job !== parent.job);
    if (!edit.children.length || edit.children.length + keep.length > limit) throw Error("Full");
    const ids = new Set([...existing, ...drafts, parent].map((v) => v.id));
    const jobs = new Set([...drafts, parent].map((v) => v.job));
    const added = edit.children.map((child) => {
      if (ids.has(child.id) || jobs.has(child.job)) throw Error("Duplicate");
      if (
        child.split ||
        child.review ||
        child.initial ||
        child.corrected ||
        child.expires !== parent.expires ||
        (parent.deviceOnly && !child.deviceOnly) ||
        (child.vision && child.deviceOnly)
      )
        throw Error("Invalid child");
      ids.add(child.id);
      jobs.add(child.job);
      return draftSchema.parse({ ...child, state: "waiting" });
    });
    // Single SQLCipher save with the ledger and every pending sibling.
    book.batch = [...keep, ...added];
    delete book.scan;
    return;
  }
  if (edit.type === "append") {
    if (book.scan || drafts.length >= limit) throw Error("Full");
    if (
      [...drafts, ...existing].some((r) => r.id === edit.scan.id) ||
      drafts.some((d) => d.job === edit.scan.job)
    )
      throw Error("Duplicate");
    book.batch = [...drafts, draftSchema.parse({ ...edit.scan, state: "waiting" })];
    return;
  }
  if (edit.type === "register") {
    if (!edit.jobs.length || new Set(edit.jobs).size !== edit.jobs.length) throw Error("Selection");
    const seen = overlay(book.rows, book.queue).map((r) => r.value);
    const selected = edit.jobs.map((job) => {
      const d = drafts.find((r) => r.job === job);
      if (!d?.review || d.state !== "checked" || existing.some((r) => r.id === d.id))
        throw Error("Stale job");
      const value = verified(d.review);
      if (
        seen.some(
          (v) =>
            v.kind === "purchase" &&
            v.status !== "cancelled" &&
            productKey(v.shop) === productKey(value.shop) &&
            v.date === value.date &&
            amount(v) === amount(value) &&
            (!v.receipt || v.receipt.time === value.receipt?.time),
        )
      )
        throw Error("Possible duplicate");
      seen.push(value);
      // Stable operation identifier across cold starts, distinct from the image key.
      return operation.parse({ op: job, id: d.id, base: 0, value });
    });
    const originals = drafts
      .filter((d) => edit.jobs.includes(d.job))
      .map(({ id, job, image, raw, expires, initial, vision }) => ({
        id,
        job,
        image,
        raw,
        expires,
        initial,
        vision,
      }));
    for (const d of drafts)
      if (edit.jobs.includes(d.job) && d.review) {
        book.productNames = learnProductNames(book.productNames ?? [], d.review);
        book.receiptNameHistory = recordNameCorrections(
          book.receiptNameHistory ?? [],
          d.id,
          d.review,
        );
      }
    book.originals = [...originals.reverse(), ...(book.originals ?? [])].slice(0, limit);
    book.queue.push(...selected);
    book.batch = drafts.filter((d) => !edit.jobs.includes(d.job));
    return;
  }
  const d = drafts.find((r) => r.job === edit.job);
  if (!d) throw Error("Stale job");
  if (edit.type === "cancelDraft") {
    book.batch = drafts.filter((r) => r !== d);
    return;
  }
  if (d.split) throw Error("Split required");
  if (edit.type === "uncheck") {
    if (d.state !== "checked") throw Error("Not checked");
    d.state = "review";
  } else if (edit.type === "replace") {
    if (d.review || drafts.some((r) => r.job === edit.next)) throw Error("Stale job");
    if (edit.preparedText !== undefined) {
      if (!d.vision) throw Error("Unexpected image");
      d.raw = edit.preparedText;
      d.vision = false;
    }
    d.job = edit.next;
    d.corrected = edit.corrected ?? d.corrected;
    d.state = "waiting";
  } else if (edit.type === "failed") {
    if (d.review) throw Error("Stale job");
    d.state = "failed";
  } else if ("review" in edit) {
    if (edit.type === "candidate" && d.review) throw Error("Stale job");
    if (edit.type === "check") verified(edit.review);
    if (edit.type === "candidate") d.initial ??= edit.review;
    d.review = edit.type === "candidate" ? reviewWithSources(edit.review) : edit.review;
    d.state = edit.type === "check" ? "checked" : "review";
  }
}
