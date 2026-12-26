import { adLine, type Offer, type Row } from "../contracts/index.ts";
import { prices, productKey } from "./index.ts";

const product = /^(ヨーグルト|たまご|牛乳|ミルク|食パン|洗剤)$/;
export function allowedFlyer(raw: string, positions: string) {
  const lines = raw
    .split("\n")
    .map((l) => l.normalize("NFKC").replace(/\s/g, "").replace(/mL/g, "ml"));
  const accepted = lines.filter((l) => adLine.safeParse(l).success);
  if (lines.length !== accepted.length) accepted.push("要確認");
  const index = lines.findIndex((l) => product.test(l));
  return {
    text: accepted.slice(0, 35).concat(accepted.length > 35 ? ["要確認"] : []),
    position: Number(positions.split(",")[index] ?? 0),
  };
}
export function extractOffer(lines: string[]): Offer {
  let unknown = lines.includes("要確認");
  function one(pattern: RegExp) {
    const found = lines.filter((l) => pattern.test(l));
    if (found.length !== 1) unknown = true;
    return found[0] ?? "";
  }
  const shop = one(/マート$|商店$/),
    name = one(product),
    maker = one(/食品$|牧場$/);
  const spec = one(/^\d+(kg|g|ml|L|個)$/);
  const size = (Number.parseInt(spec, 10) || 0) * (/kg$|L$/.test(spec) ? 1000 : 1);
  const yen = Number(one(/^税込/).slice(2, -1));
  const count = Number.parseInt(one(/点セット$/), 10) || 1;
  function stamp(re: RegExp) {
    const v = one(re).slice(2).replaceAll("/", "-");
    if (v.length !== 15) unknown = true;
    const iso = `${v.slice(0, 10)}T${v.slice(10)}`;
    if (
      !Number.isFinite(Date.parse(`${iso}Z`)) ||
      new Date(`${iso}Z`).toISOString().slice(0, 16) !== iso
    ) {
      unknown = true;
      return "";
    }
    return iso;
  }
  const published = stamp(/^掲載/),
    start = stamp(/^開始/),
    end = stamp(/^終了/);
  const conditions = lines.filter((l) => /限定$|以上$|必須$|まで$|条件なし/.test(l));
  if (
    !conditions.length ||
    (conditions.includes("条件なし") && conditions.length > 1) ||
    published > end ||
    start > end ||
    !yen ||
    conditions.some((l) => l.endsWith("まで") && Number.parseInt(l, 10) < count)
  )
    unknown = true;
  return {
    shop,
    name: name === "ミルク" && shop === "みどりマート" ? "牛乳" : name,
    maker,
    size,
    unit: /g$/.test(spec) ? "g" : /ml$|L$/.test(spec) ? "ml" : "個",
    yen,
    count,
    published,
    start,
    end,
    conditions,
    unknown,
  };
}
export const japanTime = (date = new Date()) =>
  new Date(date.getTime() + 32400000).toISOString().slice(0, 16);
export const matchKey = (s: string) => productKey(s).replace(/\s/g, "");
export function compareOffer(
  o: Offer,
  rows: Row[],
  target: string,
  quantity: number,
  confirmed: boolean,
  now = japanTime(),
) {
  const first = new Date(Date.parse(`${now.slice(0, 10)}T00:00Z`) - 89 * 86400000)
    .toISOString()
    .slice(0, 10);
  const day = target.slice(0, 10);
  const eligible =
    !!o.published &&
    o.published <= now &&
    !!o.start &&
    !!o.end &&
    target >= o.start &&
    target <= o.end &&
    now <= o.end &&
    day >= now.slice(0, 10) &&
    (!o.conditions.includes("土曜限定") || new Date(`${day}T00:00Z`).getUTCDay() === 6);
  const unit = o.unit === "個" ? 1 : 100;
  const history = prices(rows).filter(
    (l) =>
      l.date >= first &&
      l.date <= now.slice(0, 10) &&
      matchKey(l.name) === matchKey(o.name) &&
      o.unit === l.unit,
  );
  const values = history.map((l) => l.price).sort((a, b) => a - b);
  const n = values.length;
  const median = n ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2 : 0;
  const conditional = o.conditions.some((c) => c !== "条件なし" && c !== "土曜限定");
  const comparable =
    eligible &&
    !o.unknown &&
    quantity === o.count &&
    (!conditional || confirmed) &&
    !!o.size &&
    median > 0 &&
    o.yen > 0;
  const price = comparable ? (o.yen * unit) / (o.size * o.count) : null;
  const difference = price === null ? null : ((median - price) * o.size * o.count) / unit;
  return {
    eligible,
    conditional,
    history,
    n,
    median,
    min: values[0],
    price,
    difference,
    reference: n < 3 || history.some((l) => l.size !== o.size),
    otherSize: history.some((l) => l.size !== o.size),
    score:
      (eligible && !o.unknown ? 1000 : 0) +
      Math.min(n, 90) +
      (price === null ? 0 : Math.max(0, 1 - price / median)),
  };
}
