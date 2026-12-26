import { createHash } from "node:crypto";
const subjects = process.argv[2] === "pair" ? ["A", "B"] : ["A", "B", "C", "D", "sample"];
for (const [i, sub] of subjects.entries()) {
  const tag = createHash("sha256").update(`google:${sub}`).digest("base64url");
  console.log(`INSERT INTO pilot VALUES(${i + 1},'https://accounts.google.com','${tag}');`);
}
