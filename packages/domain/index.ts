export function per100g(yen: number, grams: number | null) {
  return grams !== null &&
    Number.isFinite(grams) &&
    grams > 0 &&
    Number.isSafeInteger(yen) &&
    yen >= 0
    ? (yen * 100) / grams
    : null;
}

export function tokyoMonth(date: Date) {
  return new Date(date.getTime() + 9 * 3600000).toISOString().slice(0, 7);
}

export function setSaving(regular: number, setPrice: number, required: number, quantity: number) {
  if (!Number.isSafeInteger(required) || required < 2 || quantity !== required) return null;
  return regular * quantity - setPrice;
}

import type { Row, Purchase, Operation } from "../contracts/index.ts";
export const productKey = (name: string) =>
  name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export function prices(rows: Row[]) {
  return rows
    .flatMap(({ value, id }) =>
      value.kind === "purchase" && value.status === "confirmed"
        ? value.lines.map((line, index) => ({
            lineId: [id, index].join("-"),
            ...line,
            id,
            date: value.date,
            shop: value.shop,
            key: productKey(line.name),
            price: (line.yen / (line.quantity * line.size)) * (line.unit === "個" ? 1 : 100),
          }))
        : [],
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}
export function monthly(rows: Row[], month: string) {
  return prices(rows).reduce(
    (total, line) => (line.date.startsWith(`${month}-`) ? total + line.yen : total),
    0,
  );
}
export function amount(value: Purchase) {
  return value.lines.reduce((n, line) => n + line.yen, 0);
}
export function overlay(rows: Row[], queue: Operation[]) {
  const result = new Map(rows.map((row) => [row.id, row]));
  for (const op of queue) result.set(op.id, { id: op.id, value: op.value, version: op.base + 1 });
  return Array.from(result.values());
}
export * from "./receipt.ts";
export * from "./flyers.ts";
export * from "./luna.ts";
