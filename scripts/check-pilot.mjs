import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { approvedPilot } from "../packages/contracts/approval.ts";

// Allow only the checked-in, closed template. Never print unexpected values.
const path = new URL("../apps/api/wrangler.pilot.jsonc", import.meta.url);
const expected = {
  name: "kaimemo-preview",
  main: "pilot.ts",
  compatibility_date: "2026-08-22",
  d1_databases: [
    {
      binding: "DB",
      database_name: "kaimemo-preview-db",
      database_id: "00000000-0000-0000-0000-000000000000",
    },
  ],
  durable_objects: { bindings: [{ name: "FAMILY_DB", class_name: "FamilyStore" }] },
  migrations: [{ tag: "v1", new_sqlite_classes: ["FamilyStore"] }],
  workers_dev: false,
  preview_urls: false,
  vars: { PILOT_ONLY: "1" },
};
try {
  const config = JSON.parse(readFileSync(path, "utf8"));
  if (approvedPilot() !== null || !isDeepStrictEqual(config, expected)) throw Error();
  console.log("Closed pilot template verified locally. No cloud state checked.");
} catch {
  console.error("Unexpected pilot configuration. Stopping before Wrangler.");
  process.exitCode = 1;
}
