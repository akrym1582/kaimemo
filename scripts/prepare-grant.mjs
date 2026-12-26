import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { admission } from "./admission.mjs";

try {
  const [record, jwks, out] = process.argv.slice(2);
  const root = realpathSync(resolve(import.meta.dirname, "..")) + sep;
  if (
    process.argv.length !== 5 ||
    process.stdin.isTTY ||
    [record, jwks].some((p) => realpathSync(p).startsWith(root)) ||
    (realpathSync(dirname(resolve(out))) + sep).startsWith(root)
  )
    throw Error();
  const token = readFileSync(0, "utf8").trim();
  if (token.length > 8192) throw Error();
  const load = (path) => JSON.parse(readFileSync(path, "utf8"));
  const sql = await admission(load(record), load(jwks), token);
  writeFileSync(out, sql, { flag: "wx", mode: 0o600 });
  console.log("Prepared one expiring grant. No database connection.");
} catch {
  console.error("Admission refused");
  process.exitCode = 1;
}
