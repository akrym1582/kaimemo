import type { Listing, Row } from "../contracts/index.ts";
import { matchKey } from "./flyers.ts";
import { prices } from "./index.ts";
export const key = (s: string) =>
  matchKey(s).replace(/[ぁ-ん]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96));
export function stamp(s: string) {
  const d = new Date(s + "Z");
  return (
    /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) &&
    Number.isFinite(d.valueOf()) &&
    d.toISOString().slice(0, 16) === s
  );
}
export function valid(o: Listing) {
  return !!(
    key(o.name) &&
    key(o.shop) &&
    o.size &&
    o.count &&
    o.yen &&
    o.unit !== "?" &&
    o.tax === "税込" &&
    o.weekday !== "?" &&
    o.terms.trim() &&
    !/不明|要確認|[?？]/.test(o.terms) &&
    o.member &&
    o.member !== "?" &&
    (!o.maxCount || o.maxCount >= o.count) &&
    stamp(o.start) &&
    stamp(o.end) &&
    o.start <= o.end
  );
}
export const blank: Listing = {
  name: "",
  shop: "",
  maker: "",
  size: 0,
  unit: "?",
  count: 1,
  yen: 0,
  start: "",
  end: "",
  weekday: "?",
  member: "?",
  terms: "",
  tax: "?",
  verified: false,
};
// Keep unassociated price lines separate. Never infer the period or unconditional eligibility.
export function hints(raw: string, ys: string) {
  const lines = raw
    .normalize("NFKC")
    .split("\n")
    .map((l) => l.replace(/\s/g, ""));
  const shop = lines.find((l) => /店$|マート$|商店$/.test(l) && l.length <= 40) ?? "";
  const stampFor = (prefix: string) => {
    const s =
      lines
        .find((l) => l.startsWith(prefix))
        ?.slice(2)
        .replaceAll("/", "-") ?? "";
    const d = s.slice(0, 10) + "T" + s.slice(10);
    return stamp(d) ? d : "";
  };
  const list: Listing[] = [];
  for (const [i, line] of lines.entries()) {
    const m = /^(.*?)(税込|税別|本体)?([1-9]\d{0,5})円$/.exec(
      line.replace(/(\d),(?=\d{3}円)/, "$1"),
    );
    if (!m || /以上|合計|値引|割引|引き/.test(line)) continue;
    const prefix = m[1] || lines[i - 1] || "";
    const spec = /(\d{1,5})(kg|g|ml|l|個)$/i.exec(prefix);
    const name = (spec ? prefix.slice(0, spec.index) || lines[i - 2] : prefix) ?? "";
    const u = spec?.[2].toLowerCase();
    list.push({
      ...blank,
      shop,
      name: name.slice(0, 50),
      start: stampFor("開始"),
      end: stampFor("終了"),
      size:
        spec && Number(spec[1]) <= (u === "kg" || u === "l" ? 999 : 99999)
          ? Number(spec[1]) * (u === "kg" || u === "l" ? 1000 : 1)
          : 0,
      unit:
        u === "g" || u === "kg" ? "g" : u === "l" || u === "ml" ? "ml" : u === "個" ? "個" : "?",
      yen: Number(m[3]),
      tax: m[2] === "税込" ? "税込" : m[2] ? "税別" : "?",
      position: Math.min(100, Math.max(0, Number(ys.split(",")[i]) || 0)),
    });
    if (list.length === 20) break;
  }
  return list;
}
// Index confirmed purchases once per screen, never per clipping.
export function recent(rows: Row[], now: string) {
  const first = new Date(Date.parse(now.slice(0, 10) + "T00:00Z") - 89 * 86400000)
    .toISOString()
    .slice(0, 10);
  const result = new Map<string, ReturnType<typeof prices>>();
  for (const p of prices(rows)) {
    if (p.date < first || p.date > now.slice(0, 10)) continue;
    const id = key(p.name);
    const list = result.get(id) ?? [];
    list.push(p);
    result.set(id, list);
  }
  return result;
}
export function evaluate(
  o: Listing,
  rows: Row[] | ReturnType<typeof recent>,
  now: string,
  target = now,
  quantity = o.count,
  confirmed = false,
  plannedOnly?: boolean,
) {
  const matches =
    (Array.isArray(rows) ? recent(rows, now) : rows).get(key(o.historyName || o.name)) ?? [];
  // A receipt contributes exactly one observation, even when a checkout splits
  // one SKU into several lines. Keep the unrounded, net tax-inclusive price.
  const unit = o.unit === "個" ? 1 : 100;
  const lines = matches.filter((p) => p.unit === o.unit && p.size > 0);
  const purchases = new Map<
    string,
    {
      id: string;
      date: string;
      shop: string;
      name: string;
      quantity: number;
      capacity: number;
      yen: number;
    }
  >();
  for (const p of lines) {
    const row = purchases.get(p.id) ?? {
      id: p.id,
      date: p.date,
      shop: p.shop,
      name: p.name,
      quantity: 0,
      capacity: 0,
      yen: 0,
    };
    row.yen += p.yen;
    row.quantity += p.quantity;
    row.capacity += p.size * p.quantity;
    purchases.set(p.id, row);
  }
  const compatible = Array.from(purchases.values(), (p) => ({
    ...p,
    price: (p.yen * unit) / p.capacity,
  }));
  const sorted = compatible.map((p) => p.price).sort((a, b) => a - b);
  const n = sorted.length,
    frequency = n;
  const median = n ? (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2 : 0;
  const price =
    o.size && o.count && o.unit !== "?" && o.tax === "税込" && o.yen
      ? (o.yen * unit) / (o.size * o.count)
      : null;
  const conditional =
    !!o.minSpend || o.terms !== "条件なし" || o.member === "会員限定" || o.count > 1;
  const reason =
    !o.verified || !valid(o)
      ? "要確認"
      : now > o.end
        ? "期限切れ"
        : !stamp(target) || target < now || target < o.start || target > o.end
          ? "対象時間外"
          : o.weekday !== "毎日" &&
              "日月火水木金土"[new Date(target + "Z").getUTCDay()] !== o.weekday
            ? "対象曜日外"
            : quantity !== o.count
              ? "単品価格不明"
              : !n
                ? matches.length
                  ? "単位違い"
                  : "履歴なし"
                : frequency < 3 ||
                    lines.length !== matches.length ||
                    lines.some((p) => p.size !== o.size) ||
                    !median
                  ? "参考"
                  : !confirmed
                    ? "同一商品・条件の確認待ち"
                    : conditional && plannedOnly !== true
                      ? plannedOnly === false
                        ? "追加支出あり ・ 比較対象外"
                        : "購入予定の確認待ち"
                      : "比較可能";
  const difference =
    reason === "比較可能" && price !== null
      ? Math.round(((median - price) * o.size * o.count) / unit)
      : null;
  return {
    conditional,
    reason,
    median,
    min: sorted[0],
    frequency,
    price,
    difference,
    unit,
    compatible,
    tier:
      difference !== null
        ? difference > 0
          ? 0
          : 3
        : ["同一商品・条件の確認待ち", "購入予定の確認待ち", "追加支出あり ・ 比較対象外"].includes(
              reason,
            )
          ? 1
          : ["対象時間外", "期限切れ", "対象曜日外"].includes(reason)
            ? 4
            : 2,
  };
}
type Ranked = ReturnType<typeof evaluate>;
export function savingsFirst(a: Ranked, b: Ranked) {
  return a.tier - b.tier || (b.difference ?? 0) - (a.difference ?? 0) || b.frequency - a.frequency;
}
