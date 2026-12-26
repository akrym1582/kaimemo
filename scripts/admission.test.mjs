import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { approve, openWindow } from "./admission.mjs";

test("operator approval pins the exact pending row, expires, and cannot restore revoked access", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE sessions(device TEXT, revoked INTEGER);CREATE TABLE devices(id TEXT,user_id TEXT);CREATE TABLE challenges(hash TEXT);" +
      readFileSync("apps/api/migrations/0005_pilot.sql", "utf8") +
      readFileSync("apps/api/migrations/0006_enrollment.sql", "utf8"),
  );
  const fill = () => {
    db.exec(openWindow(1));
    db.prepare("UPDATE enrollment SET subject_tag=?,receipt=?").run("x".repeat(43), "a".repeat(32));
    return {
      ...db.prepare("SELECT slot,window_id,receipt,subject_tag,expires FROM enrollment").get(),
      consent: "verified-in-person",
    };
  };
  const row = fill();
  assert.throws(() => openWindow(3));
  assert.throws(() => db.exec(openWindow(2)));
  for (const change of [
    { consent: null },
    { slot: 3 },
    { email: "x" },
    { receipt: "' OR 1" },
    { idToken: "forbidden" },
  ])
    assert.throws(() => approve({ ...row, ...change }));
  for (const change of [
    { slot: 2 },
    { receipt: "b".repeat(32) },
    { window_id: "b".repeat(32) },
    { subject_tag: "y".repeat(43) },
    { expires: row.expires + 1 },
  ])
    assert.equal(db.prepare(approve({ ...row, ...change })).run().changes, 0);
  const sql = approve(row);
  assert.equal(db.prepare(sql).run().changes, 1);
  assert.throws(() => db.exec(openWindow(1)));
  db.exec(openWindow(2));
  db.exec("DELETE FROM pilot");
  assert.equal(db.prepare("SELECT count(*) n FROM enrollment").get().n, 0);
  assert.equal(db.prepare(sql).run().changes, 0);
  const other = fill();
  assert.equal(db.prepare(sql).run().changes, 0);
  db.exec("UPDATE enrollment SET expires=1");
  assert.equal(db.prepare(approve({ ...other, expires: 1 })).run().changes, 0);
  db.close();
});
