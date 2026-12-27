import { masked } from "../contracts/index.ts";

// Deliberately narrow: no arbitrary standalone names. Unknown shops and items
// require an explicit field label added by the reviewer.
export function minimized(raw: string) {
  const result: string[] = [];
  for (const original of raw.split(/[\r\n]/)) {
    const line = original
      .normalize("NFKC")
      .replace(/\s/g, "")
      .replace(/mL/g, "ml")
      .replace(/^(\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(\d\d:\d\d)$/, "$1 $2");
    if (masked.element.safeParse(line).success) result.push(line);
    else if (
      !/(会員|番号|カード|氏名|住所|個人|支払|電話|様|担当|レジ|ポイント|顧客|指示|命令|送信|無視|実行|返金|秘密|暗証)/u.test(
        line,
      ) &&
      /^(?:店名:[ぁ-んァ-ヶー一-龯々]{2,24}店|商品:[ぁ-んァ-ヶー一-龯々]{2,24}(?:[1-9]\d{0,3}(?:ml|g))?[1-9]\d?個\d{1,5}円)$/u.test(
        line,
      )
    )
      result.push(line);
  }
  return result.slice(0, 100);
}
