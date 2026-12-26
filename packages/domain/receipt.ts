import type { Candidate, ReceiptLine } from "../contracts/index.ts";
import { masked } from "../contracts/index.ts";

export function redact(raw: string) {
  const result: string[] = [];
  for (const source of raw.split(/[\r\n]+/)) {
    const line = source
      .normalize("NFKC")
      .replace(/\s/g, "")
      .replace(/mL/g, "ml")
      .replace(/(\d{4}[/.-]\d{1,2}[/.-]\d{2})(\d\d:\d\d)$/, "$1 $2");
    if (masked.element.safeParse(line).success) result.push(line);
  }
  return result.slice(0, 100);
}

// Mock provider reads only the approved text. Missing facts stay unknown.
export function interpret(text: string[]): Candidate {
  const result: Candidate = {
    shop: "",
    date: "",
    time: "",
    total: null,
    lines: [],
    confidence: "低",
  };
  for (const line of text) {
    const date = line.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?: (\d\d:\d\d))?$/);
    const product = line.match(/^([^\d]+)(?:(\d+)(ml|g))?(\d+)個(\d+)円$/);
    const tax = line.match(/^(内税|外税)(8|10)%$/);
    const last = result.lines.at(-1);
    if (line === "みどりマート" || line === "あおぞら商店") result.shop = line;
    else if (date) {
      result.date = [date[1], date[2].padStart(2, "0"), date[3].padStart(2, "0")].join("-");
      result.time = date[4] ?? "";
    } else if (product)
      result.lines.push({
        name:
          result.shop === "みどりマート" && product[1] === "ミルク"
            ? "牛乳"
            : result.shop === "あおぞら商店" && product[1] === "玉子"
              ? "たまご"
              : product[1],
        quantity: Number(product[4]),
        size: Number(product[2] ?? 1),
        unit: (product[3] ?? "個") as ReceiptLine["unit"],
        gross: Number(product[5]),
        discount: 0,
        tax: "?",
        rate: "?",
      });
    else if (last && tax) {
      last.tax = tax[1] as ReceiptLine["tax"];
      last.rate = tax[2] as ReceiptLine["rate"];
    } else if (last && line.startsWith("値引")) last.discount += Number(line.slice(2, -1));
    else if (line.startsWith("合計")) result.total = Number(line.slice(2, -1));
  }
  if (
    result.shop &&
    result.date &&
    result.time &&
    result.total !== null &&
    result.lines.length &&
    result.lines.every((l) => l.tax !== "?")
  )
    result.confidence = "要確認";
  return result;
}

export function calculate(lines: ReceiptLine[]) {
  const values = lines.map((l) => l.gross - l.discount);
  if (
    !lines.length ||
    lines.some(
      (l, i) =>
        l.rate === "?" || l.tax === "?" || !Number.isSafeInteger(values[i]) || values[i] < 0,
    )
  )
    return null;
  // Round once per tax rate. Allocate the remainder to the largest fractions.
  for (const rate of [8, 10]) {
    const group = lines.flatMap((l, i) =>
      l.tax === "外税" && Number(l.rate) === rate ? [{ i, tax: values[i] * rate }] : [],
    );
    let tax = Math.floor(group.reduce((s, x) => s + x.tax, 0) / 100);
    for (const x of group) {
      values[x.i] += Math.floor(x.tax / 100);
      tax -= Math.floor(x.tax / 100);
    }
    for (const x of group.sort((a, b) => (b.tax % 100) - (a.tax % 100)).slice(0, tax))
      values[x.i]++;
  }
  return { values, total: values.reduce((s, x) => s + x, 0) };
}
export function imageId(hash: string) {
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `5${hash.slice(13, 16)}`,
    `a${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join("-");
}
