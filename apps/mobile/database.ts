import { draftSchema, limit } from "./batch";
import { samples } from "./samples";
import { mode } from "./mode";
import * as Crypto from "expo-crypto";
import * as vault from "expo-secure-store";
import { openDatabaseAsync } from "expo-sqlite";
import { identity } from "./session";

import { requireNativeModule } from "expo";
import { StorageUnavailable, unlock, reconcile } from "./cipher";
export { StorageUnavailable };
async function open(file: string, key: string) {
  return unlock(await openDatabaseAsync(file, { useNewConnection: true }), key);
}
const pointer = "registration.current";
const scopeFor = (family: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${identity()}:${family}`);
async function scopes(): Promise<string[]> {
  const raw = await vault.getItemAsync(pointer);
  return !raw ? [] : raw.startsWith("[") ? JSON.parse(raw) : [raw];
}
export async function purgeExcept(ids: string[] = [], only?: string) {
  const allowed = await Promise.all(ids.map(scopeFor));
  const all = await scopes();
  const target = only ? await scopeFor(only) : null;
  for (const current of all)
    if (!target || target === current)
      await reconcile(
        current,
        allowed,
        async (scope) => {
          const slot = `database.${scope}`;
          await vault.deleteItemAsync(slot);
          if ((await vault.getItemAsync(slot)) !== null) throw new StorageUnavailable();
        },
        async (scope) => {
          await requireNativeModule("KaimemoDevice").eraseRegistration(scope);
        },
        async () => {
          const keep = (await scopes()).filter((s) => s !== current);
          if (keep.length) await vault.setItemAsync(pointer, JSON.stringify(keep));
          else await vault.deleteItemAsync(pointer);
        },
      );
}
export async function saveRegistration(family: string, label: string) {
  try {
    const scope = await scopeFor(family);
    const all = await scopes();
    if (!all.includes(scope)) await vault.setItemAsync(pointer, JSON.stringify([...all, scope]));
    const file = `${scope}.db`,
      slot = `database.${scope}`;
    let key = await vault.getItemAsync(slot);
    if (!key) {
      key = Array.from(await Crypto.getRandomBytesAsync(32), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      await vault.setItemAsync(slot, key, { requireAuthentication: false });
    }
    const db = await open(file, key);
    try {
      await db.execAsync(
        "CREATE TABLE IF NOT EXISTS registration(id INTEGER PRIMARY KEY, label TEXT NOT NULL)",
      );
      await db.runAsync("INSERT OR REPLACE INTO registration VALUES(1,?)", label);
    } finally {
      await db.closeAsync();
    }
    if (mode === "e2e") {
      const wrong = (key.startsWith("0") ? "1" : "0") + key.slice(1);
      const unexpected = await open(file, wrong).catch(() => null);
      if (unexpected) {
        await unexpected.closeAsync();
        throw new StorageUnavailable();
      }
    }
    const reopened = await open(file, key);
    try {
      const row = await reopened.getFirstAsync<{ label: string }>(
        "SELECT label FROM registration WHERE id=1",
      );
      if (row?.label !== label) throw new StorageUnavailable();
    } finally {
      await reopened.closeAsync();
    }
  } catch {
    throw new StorageUnavailable();
  }
}

import {
  snapshot,
  operation,
  scanSchema,
  flyerSchema,
  productNames,
  familyNames,
  nameEdits,
  pendingProductNames,
  nameStatus,
  receiptNameHistory,
} from "@kaimemo/contracts";
import { z } from "zod";
import type { Book } from "./outbox";
const schema = z.object({
  productNames: productNames.optional(),
  familyNames: familyNames.optional(),
  nameEdits: nameEdits.optional(),
  pendingProductNames: pendingProductNames.optional(),
  nameStatus: z.union([nameStatus, z.literal("offline")]).optional(),
  receiptNameHistory: receiptNameHistory.optional(),
  scan: scanSchema.optional(),
  flyer: flyerSchema.optional(),
  awaiting: z.boolean().optional(),
  rows: snapshot,
  queue: z.array(operation),
  conflicts: z.array(operation),
});
export async function bookFile(family: string | null) {
  const scope = family ? await scopeFor(family) : "sample";
  const slot = `database.${scope}`;
  let key = await vault.getItemAsync(slot);
  if (!family && !key) {
    key = Array.from(await Crypto.getRandomBytesAsync(32), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    await vault.setItemAsync(slot, key);
  }
  if (!key) throw new StorageUnavailable();
  const db = await open(`${scope}.db`, key);
  try {
    await db.execAsync(
      "CREATE TABLE IF NOT EXISTS receipt_drafts(id TEXT PRIMARY KEY,body TEXT NOT NULL);CREATE TABLE IF NOT EXISTS flyer_source(part INTEGER PRIMARY KEY,chunk TEXT NOT NULL);CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL);CREATE TABLE IF NOT EXISTS originals(id TEXT PRIMARY KEY,body TEXT NOT NULL)",
    );
    const row = await db.getFirstAsync<{ body: string }>("SELECT body FROM ledger WHERE id=1");
    const book: Book = row
      ? schema.parse(JSON.parse(row.body))
      : { rows: mode === "demo" && !family ? samples() : [], queue: [], conflicts: [] };
    if (!row && mode === "demo" && !family)
      await db.runAsync("INSERT INTO ledger VALUES(1,?)", JSON.stringify(book));
    let previousDocument = book.flyer?.id;
    if (previousDocument)
      book.source = (
        await db.getAllAsync<{ chunk: string }>("SELECT chunk FROM flyer_source ORDER BY part")
      )
        .map((r) => r.chunk)
        .join("");
    const stored = await db.getAllAsync<{ body: string }>(
      "SELECT body FROM originals ORDER BY rowid DESC",
    );
    book.originals = stored.map((o) => scanSchema.parse(JSON.parse(o.body)));
    const pending = await db.getAllAsync<{ id: string; body: string }>(
      "SELECT id,body FROM receipt_drafts ORDER BY rowid",
    );
    book.batch = z
      .array(draftSchema)
      .max(limit)
      .parse(pending.map((r) => JSON.parse(r.body)));
    let priorJobs = new Map(pending.map((r) => [r.id, r.body]));
    const previous = new Set(book.originals.map((o) => o.id));
    return {
      book,
      async save() {
        const originals = book.originals ?? [];
        const current = new Set(originals.map((o) => o.id));
        if (current.size > limit) throw new StorageUnavailable();
        const jobs = new Map(
          z
            .array(draftSchema)
            .max(limit)
            .parse(book.batch ?? [])
            .map((d) => [d.id, JSON.stringify(d)]),
        );
        await db.withTransactionAsync(async () => {
          // One bounded row per photo, in the same transaction as the outbox.
          for (const id of priorJobs.keys())
            if (!jobs.has(id)) await db.runAsync("DELETE FROM receipt_drafts WHERE id=?", id);
          for (const [id, body] of jobs)
            if (priorJobs.get(id) !== body)
              await db.runAsync(
                "INSERT INTO receipt_drafts VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
                id,
                body,
              );
          await db.runAsync(
            "INSERT OR REPLACE INTO ledger VALUES(1,?)",
            JSON.stringify(schema.parse(book)),
          );
          if (previousDocument !== book.flyer?.id) {
            await db.runAsync("DELETE FROM flyer_source");
            if (book.flyer) {
              if (!book.source) throw new StorageUnavailable();
              for (let i = 0; i < book.source.length; i += 300000)
                await db.runAsync(
                  "INSERT INTO flyer_source VALUES(?,?)",
                  i,
                  book.source.slice(i, i + 300000),
                );
            }
          }
          for (const id of previous)
            if (!current.has(id)) await db.runAsync("DELETE FROM originals WHERE id=?", id);
          for (const original of originals)
            if (!previous.has(original.id))
              await db.runAsync(
                "INSERT INTO originals VALUES(?,?)",
                original.id,
                JSON.stringify(scanSchema.parse(original)),
              );
        });
        priorJobs = jobs;
        previousDocument = book.flyer?.id;
        previous.clear();
        for (const id of current) previous.add(id);
      },
      close: () => db.closeAsync(),
    };
  } catch (e) {
    await db.closeAsync();
    throw e;
  }
}
