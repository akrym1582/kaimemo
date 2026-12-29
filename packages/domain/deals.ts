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
    !o.coupon &&
    o.weekday !== "?" &&
    o.terms.trim() &&
    !/不明|要確認|クーポン|割引券|[?？]/.test(o.terms) &&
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
// Keep printed money in base 10. A fractional price is not a confirmed amount due.
export function printedMoney(value: string) {
  const s = value.normalize("NFKC").trim();
  return /^(?:[1-9]\d{0,6}|[1-9]\d{0,2}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(s) &&
    s.replaceAll(",", "").split(".")[0].length <= 7
    ? s.replaceAll(",", "")
    : undefined;
}
const packLabel = /^(?:\d+(?:g|ml)×)?\d+(?:食|本|個)(?:入り?|パック)$|^\d*パック$/i;
export function hints(raw: string, ys: string, columns?: string) {
  const lines = raw
    .normalize("NFKC")
    .split("\n")
    .map((l) => l.replace(/\s/g, ""));
  const shops = lines.filter((l) => /店$|マート$|商店$/.test(l) && l.length <= 40);
  const shop = shops.length === 1 ? shops[0] : "";
  const heights = ys.split(",").map(Number);
  const boxes = columns?.split(",").map((v) => v.split(":").map(Number));
  const near = (i: number, j: number, anchor = i) => {
    if (!boxes) return true;
    const [l, r] = boxes[i] ?? [],
      [a, b] = boxes[j] ?? [];
    return (
      Math.abs(heights[anchor] - heights[j]) <= 14 &&
      Math.abs(heights[i] - heights[j]) <= 32 &&
      Math.min(r, b) - Math.max(l, a) >= 0.5 * Math.min(r - l, b - a) &&
      r > l &&
      b > a
    );
  };
  const list: Listing[] = [];
  for (const [i, line] of lines.entries()) {
    // Do not parse the suffix of an invalid amount or a spend threshold.
    if (line.length > 150 || /以上|合計|値引|割引|引き|クーポン|より|から/.test(line)) continue;
    const inline = /^([^円]*(?:税別|税抜き?|本体)[\d,.]+円)\(?税込み?([\d,.]+)円\)?$/.exec(line);
    const priceLine = inline?.[1] ?? line;
    if (priceLine.slice(0, -2).includes("円")) continue;
    const match = /^(.*?)(?:\()?(税込み?|税別|税抜き?|本体)?([\d,.]+)円\)?$/.exec(priceLine);
    if (!match || (/[\d.,円]$/.test(match[1]) && !match[2])) continue;
    const money = printedMoney(match[3]);
    if (!money) continue;
    const tax = match[2]?.startsWith("税込") ? "税込" : match[2] ? "税別" : "?";
    const previous: number[] = [];
    for (let j = i - 1; j >= 0 && i - j <= 10 && previous.length < 4; j--) {
      // A name may sit two rows above its price. Chain only short gaps,
      // retaining horizontal overlap with the price itself across all rows.
      if (!near(i, j, previous.at(-1) ?? i)) continue;
      if (/[円]|以上|クーポン/.test(lines[j])) break;
      previous.push(j);
    }
    const prior = lines[previous[0]] ?? "";
    const prefix = match[1] || prior;
    const multi = /([1-9]\d?)(点|個)で$/.exec(prefix);
    const bulk = /100g(?:当たり|あたり)$/i.exec(prefix);
    const pack = /(?:\d+(?:g|ml)×)?\d+(?:食|本|個)(?:入り?|パック)$|パック$/i.test(prefix);
    const sizeMatch = /(\d{1,5})(kg|g|ml|l|個)$/i.exec(prefix);
    const spec = sizeMatch && !/[\d.,]$/.test(prefix.slice(0, sizeMatch.index)) ? sizeMatch : null;
    const label = multi || bulk || spec;
    const candidate = label
      ? prefix.slice(0, label.index) || (match[1] ? prior : lines[previous[1]])
      : pack
        ? lines[previous[1]]
        : prefix;
    // A pack size above a set price describes one item, not the set or its name.
    const wrapped = multi?.index === 0 && candidate && packLabel.test(candidate) ? candidate : "";
    const packIndex = match[1] ? 0 : 1;
    const title = previous[packIndex + 1];
    const name = wrapped
      ? boxes &&
        title !== undefined &&
        heights[title] < heights[previous[packIndex]] &&
        near(previous[packIndex], title)
        ? lines[title]
        : ""
      : candidate;
    const pieces = /^([1-9]\d{0,3})個入り?$/.exec(wrapped);
    const u = spec?.[2].toLowerCase();
    const dateLabel = previous
      .map((j) => lines[j])
      .find((l) => /^(?:\d{1,2}月\d{1,2}日|[月火水木金土日]曜日?)限定$/.test(l));
    const next = lines[i + 1] ?? "";
    const paired =
      tax === "税別" && near(i, i + 1) ? /^\(?税込み?([\d,.]+)円\)?$/.exec(next) : null;
    const gross = inline ? printedMoney(inline[2]) : paired ? printedMoney(paired[1]) : undefined;
    if (
      tax === "税込" &&
      !match[1] &&
      i > 0 &&
      near(i, i - 1) &&
      /(?:税別|税抜き?|本体)[\d,.]+円\)?$/.test(lines[i - 1]) &&
      list.at(-1)?.printedGross === money
    )
      continue;
    const printedGross = gross ?? (tax === "税込" && money.includes(".") ? money : undefined);
    const amount = gross ?? money;
    const coupon = lines
      .slice(Math.max(i - 4, 0), i + 5)
      .some((s, k) => /クーポン|割引券/.test(s) && near(i, Math.max(i - 4, 0) + k));
    list.push({
      ...blank,
      shop,
      name:
        name &&
        name !== shop &&
        !packLabel.test(name) &&
        !/円|限定|以上|クーポン|あたり|当たり|点で$|^[\d.,]+(?:kg|g|ml|l|個)$/i.test(name)
          ? name.slice(0, 50)
          : "",
      size: pieces
        ? Number(pieces[1])
        : bulk
          ? 100
          : spec && Number(spec[1]) <= (u === "kg" || u === "l" ? 999 : 99999)
            ? Number(spec[1]) * (u === "kg" || u === "l" ? 1000 : 1)
            : 0,
      unit: pieces
        ? "個"
        : bulk || u === "g" || u === "kg"
          ? "g"
          : u === "l" || u === "ml"
            ? "ml"
            : u === "個"
              ? "個"
              : "?",
      count: multi ? Number(multi[1]) : 1,
      terms:
        multi || bulk || pack
          ? "要確認 ・ " +
            (wrapped ? wrapped.slice(-40) + " ・ " : "") +
            (wrapped ? prefix + money + "円" : prefix).slice(-45)
          : "",
      dateLabel,
      coupon: coupon || undefined,
      printedGross,
      printedNet: tax === "税別" ? money : undefined,
      yen: amount.includes(".") ? 0 : Number(amount),
      tax: gross ? "税込" : tax,
      position: Math.min(100, Math.max(0, heights[i] || 0)),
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
