import { snapshot } from "../../packages/contracts/index.ts";
import { interpret, redact, japanTime } from "../../packages/domain/index.ts";
export const seedId = "84d397ce-d164-4521-bd6f-1e66a9856ee0";
export const receiptId = "58a3852e-e204-4028-8195-c29a37b3e73e";
export function samples(now = new Date()) {
  return snapshot.parse([
    {
      id: seedId,
      version: 1,
      value: {
        kind: "purchase",
        date: japanTime(now).slice(0, 10),
        shop: "みどりマート",
        status: "confirmed",
        lines: [
          { name: "ヨーグルト", yen: 158, size: 400, unit: "g", quantity: 1 },
          { name: "食パン", yen: 148, size: 1, unit: "個", quantity: 1 },
        ],
      },
    },
  ]);
}
export function practiceReceipt(raw: string, now = new Date()) {
  const initial = interpret(redact(raw));
  return { initial, review: { ...initial, date: japanTime(now).slice(0, 10) } };
}
