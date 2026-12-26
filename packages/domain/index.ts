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
