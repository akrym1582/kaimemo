import type { Book } from "./outbox.ts";
import type { Flyer } from "../../packages/contracts/index.ts";
export type FlyerEdit =
  | {
      type: "listings";
      id: string;
      index: number;
      revision: number;
      entries: import("../../packages/contracts/index.ts").Listing[];
      sent?: true;
    }
  | { type: "import"; doc: Flyer; data: string; isolatedPdf?: boolean }
  | { type: "remove"; id: string }
  | { type: "page"; id: string; index: number; page: Flyer["pages"][number] };

export function editFlyer(book: Book, edit: FlyerEdit) {
  if (edit.type === "import") {
    if (
      book.flyer ||
      !edit.data ||
      edit.data.length >
        4 * Math.ceil(((edit.doc.pdf && edit.isolatedPdf ? 8 : 4) * 1024 * 1024) / 3)
    )
      throw Error("Already imported");
    book.flyer = edit.doc;
    book.source = edit.data;
    return;
  }
  const doc = book.flyer;
  if (!doc || doc.id !== edit.id) throw Error("Old flyer");
  if (edit.type === "remove") {
    delete book.flyer;
    delete book.source;
    return;
  }
  const page = doc.pages[edit.index];
  if (edit.type === "listings") {
    if (
      !page ||
      doc.expires <= Date.now() ||
      (page.revision ?? 0) !== edit.revision ||
      (page.sent && edit.sent) ||
      edit.entries.length > 20
    )
      throw Error("Changed");
    book.flyer = {
      ...doc,
      pages: doc.pages.map((p, i) =>
        i === edit.index
          ? { ...p, revision: edit.revision + 1, listings: edit.entries, sent: edit.sent || p.sent }
          : p,
      ),
    };
    return;
  }
  if (
    !page ||
    page.job !== edit.page.job ||
    page.state === "ready" ||
    page.state === "ended" ||
    doc.expires <= Date.now()
  )
    throw Error("Stale result");
  if (edit.page.state === "ready" && (!page.text || !edit.page.offer)) throw Error("Missing input");
  book.flyer = { ...doc, pages: doc.pages.map((p, i) => (i === edit.index ? edit.page : p)) };
}
