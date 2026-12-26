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
  async erase() {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("DROP TABLE IF EXISTS registration");
      this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS erased (id INTEGER PRIMARY KEY)");
    });
    await this.ctx.storage.sync();
  }
}
