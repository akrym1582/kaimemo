// Public records only. Never print identifiers or failed inputs.
import { readFileSync } from "node:fs";
import preview from "../apps/mobile/preview-config.cjs";
import { checkPins } from "../packages/contracts/preview.ts";

try {
  const paths = process.argv.slice(2);
  if (paths.length !== 3) throw Error();
  const [approved, mobile, worker] = paths.map((path) => JSON.parse(readFileSync(path, "utf8")));
  checkPins(approved, preview(mobile).pins, worker);
  console.log("Public configuration matches. No build or deployment authorized.");
} catch {
  console.error("Missing or inconsistent preview records.");
  process.exitCode = 1;
}
