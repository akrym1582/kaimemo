import {
  applyNameEdits,
  familyNames,
  type FamilyNames,
  type nameEdits,
  type NameResult,
  type Operation,
  type Row,
} from "@kaimemo/contracts";
import { productKey } from "@kaimemo/domain";
import { DurableObject } from "cloudflare:workers";
export class FamilyStore extends DurableObject {
  private active() {
    const sql = this.ctx.storage.sql;
    // An already-authorized call can arrive after deletion. Never recreate that family's data.
    if (
      sql.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='erased'").toArray().length
    )
      throw Error("Family deleted");
    sql.exec(
      "CREATE TABLE IF NOT EXISTS registration(id INTEGER PRIMARY KEY CHECK(id=1), label TEXT NOT NULL)",
    );
    return sql;
  }
  async register(label: string) {
    this.active().exec(
      "INSERT INTO registration VALUES(1,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label",
      label,
    );
  }
  async read() {
    return (
      this.active()
        .exec<{ label: string }>("SELECT label FROM registration WHERE id=1")
        .toArray()[0] ?? { label: null }
    );
  }
  private ledger() {
    const sql = this.active();
    sql.exec(
      "CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY,version INTEGER NOT NULL, body TEXT NOT NULL, pending_name TEXT UNIQUE)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS receipts(op TEXT PRIMARY KEY,actor TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL)",
    );
    return sql;
  }
  async entries(): Promise<Row[]> {
    return this.ledger()
      .exec<{ id: string; version: number; body: string }>(
        "SELECT id,version,body FROM entries ORDER BY rowid",
      )
      .toArray()
      .map(({ id, version, body }) => ({ id, version, value: JSON.parse(body) }));
  }
  async apply(actor: string, change: Operation) {
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ledger(),
        { id, value, op, base } = change;
      const payload = JSON.stringify(change);
      const prior = sql
        .exec<{ actor: string; payload: string; version: number }>(
          "SELECT * FROM receipts WHERE op=?",
          op,
        )
        .toArray()[0];
      if (prior)
        return prior.actor === actor && prior.payload === payload
          ? { version: prior.version }
          : { error: "reuse" };
      const old = sql
        .exec<{ version: number; body: string }>("SELECT version,body FROM entries WHERE id=?", id)
        .toArray()[0];
      if ((old?.version ?? 0) !== base || (old && JSON.parse(old.body).kind !== value.kind))
        return { error: "version" };
      const name = value.kind === "item" && !value.done ? productKey(value.name) : null;
      if (
        name !== null &&
        sql.exec("SELECT 1 FROM entries WHERE pending_name=? AND id<>?", name, id).toArray().length
      )
        return { error: "duplicate" };
      const version = base + 1;
      sql.exec(
        "INSERT INTO entries VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,body=excluded.body,pending_name=excluded.pending_name",
        id,
        version,
        JSON.stringify(value),
        name,
      );
      sql.exec("INSERT INTO receipts VALUES(?,?,?,?)", op, actor, payload, version);
      return { version };
    });
  }
  private nameTable() {
    const sql = this.active();
    sql.exec(
      "CREATE TABLE IF NOT EXISTS product_dictionary(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL)",
    );
    return sql;
  }
  async productDictionary(): Promise<FamilyNames> {
    const row = this.nameTable()
      .exec<{ body: string }>("SELECT body FROM product_dictionary WHERE id=1")
      .toArray()[0];
    return row ? familyNames.parse(JSON.parse(row.body)) : { generation: 0, entries: [] };
  }
  async editProductDictionary(change: ReturnType<typeof nameEdits.parse>): Promise<NameResult> {
    return this.ctx.storage.transactionSync(() => {
      const sql = this.nameTable();
      const row = sql
        .exec<{ body: string }>("SELECT body FROM product_dictionary WHERE id=1")
        .toArray()[0];
      const current = row
        ? familyNames.parse(JSON.parse(row.body))
        : { generation: 0, entries: [] };
      const result = applyNameEdits(current, change);
      if (result.status !== "stale")
        sql.exec(
          "INSERT OR REPLACE INTO product_dictionary VALUES(1,?)",
          JSON.stringify(result.dictionary),
        );
      return result;
    });
  }
  async erase() {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("DROP TABLE IF EXISTS entries");
      this.ctx.storage.sql.exec("DROP TABLE IF EXISTS product_dictionary");
      this.ctx.storage.sql.exec("DROP TABLE IF EXISTS receipts");
      this.ctx.storage.sql.exec("DROP TABLE IF EXISTS registration");
      this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS erased (id INTEGER PRIMARY KEY)");
    });
    await this.ctx.storage.sync();
  }
}
