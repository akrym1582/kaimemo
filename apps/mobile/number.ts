// Only normalize decimal digits and the thousands separator, never parse a prefix.
export function decimal(s: string) {
  const v = s.replace(/[０-９，]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (!/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(v)) return null;
  const n = Number(v.replaceAll(",", ""));
  return Number.isSafeInteger(n) && n <= 9999999 ? n : null;
}
