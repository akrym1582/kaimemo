import { DurableObject } from "cloudflare:workers";
export class FamilyStore extends DurableObject {
  async register(label: string) {
    const sql = this.ctx.storage.sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS registration(id INTEGER PRIMARY KEY CHECK(id=1), label TEXT NOT NULL)",
    );
    sql.exec(
      "INSERT INTO registration VALUES(1,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label",
      label,
    );
  }
  async read() {
    return this.ctx.storage.sql
      .exec<{ label: string }>("SELECT label FROM registration WHERE id=1")
      .one();
  }
  async erase() {
    await this.ctx.storage.deleteAll();
  }
}
