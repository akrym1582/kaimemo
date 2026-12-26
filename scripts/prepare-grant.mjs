import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { approve, openWindow } from "./admission.mjs";

try {
  const [action, input, out] = process.argv.slice(2);
  const root = realpathSync(resolve(import.meta.dirname, "..")) + sep;
  if (process.argv.length !== 5 || (realpathSync(dirname(resolve(out))) + sep).startsWith(root))
    throw Error();
  let sql;
  if (action === "open" && /^[12]$/.test(input)) sql = openWindow(Number(input));
  else if (action === "approve" && !realpathSync(input).startsWith(root))
    sql = approve(JSON.parse(readFileSync(input, "utf8")));
  else throw Error();
  writeFileSync(out, sql, { flag: "wx", mode: 0o600 });
  console.log("Prepared operator SQL. No database connection.");
} catch {
  console.error("Admission refused");
  process.exitCode = 1;
}
