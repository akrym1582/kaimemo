import { snapshot } from "../../packages/contracts/index.ts";
import { interpret, redact, japanTime } from "../../packages/domain/index.ts";
export const seedId = "84d397ce-d164-4521-bd6f-1e66a9856ee0";
export const receiptId = "58a3852e-e204-4028-8195-c29a37b3e73e";
const yogurt = { name: "ヨーグルト", yen: 158, size: 400, unit: "g", quantity: 1 } as const;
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
        lines: [yogurt, { name: "食パン", yen: 148, size: 1, unit: "個", quantity: 1 }],
      },
    },
  ]);
}
export function practiceReceipt(raw: string, now = new Date()) {
  const initial = interpret(redact(raw));
  return { initial, review: { ...initial, date: japanTime(now).slice(0, 10) } };
}

// Arithmetic exercise independent of publication dates and recent spending.
// Never feed this fallback into ranking, a savings claim or the actual ledger.
export function sampleConversion(offer: import("../../packages/contracts/index.ts").Offer) {
  if (
    offer.unknown ||
    offer.name !== yogurt.name ||
    offer.unit !== "g" ||
    offer.size <= 0 ||
    offer.count !== 1 ||
    offer.yen <= 0
  )
    return null;
  return { baseline: (100 * yogurt.yen) / yogurt.size, price: (100 * offer.yen) / offer.size };
}
