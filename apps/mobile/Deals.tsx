import { flyerResult, savedClipping, type Listing } from "@kaimemo/contracts";
import { japanTime } from "@kaimemo/domain";
import {
  blank,
  evaluate,
  printedMoney,
  hints,
  key,
  valid,
  recent,
  savingsFirst,
} from "../../packages/domain/deals";
import { useState, useRef, useEffect } from "react";
import {
  Alert,
  Image,
  Text,
  TextInput,
  Pressable,
  View,
  useColorScheme,
  AppState,
} from "react-native";
import { requireNativeModule } from "expo";
import { digestStringAsync, CryptoDigestAlgorithm, randomUUID } from "expo-crypto";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Photo } from "./Photo";
import { decimal } from "./number";
import { api, Denied, Reauthenticate } from "./session";
import type { Offers as Legacy } from "./Offers";
type Pixels = { image: string; raw: string; positions: string; columns?: string };
const device = requireNativeModule<{
  scanPhoto(photo: unknown, vision: boolean): Promise<Pixels>;
  pickReceipt(flyer: boolean): Promise<string | null>;
  flyerSource(uri: string, version: number): Promise<{ data: string; pdf: boolean; pages: number }>;
  flyerPage(data: string, pdf: boolean, index: number): Promise<Pixels>;
  readPrepared(png: string): Promise<string>;
}>("KaimemoDevice");
type Props = Parameters<typeof Legacy>[0];
type Form = Omit<Listing, "size" | "count" | "yen" | "maxCount" | "minSpend"> & {
  size: string;
  count: string;
  yen: string;
  maxCount: string;
  minSpend: string;
};
const form = (o: Listing): Form => ({
  ...o,
  maxCount: String(o.maxCount || ""),
  minSpend: String(o.minSpend || ""),
  member: o.member ?? "?",
  size: String(o.size || ""),
  count: String(o.count || ""),
  yen: String(o.yen || ""),
});
const date = (s: string) => s.normalize("NFKC").trim().replaceAll("/", "-").replace(" ", "T");
const same = (a: Listing, b: Listing) =>
  key(a.name) === key(b.name) &&
  key(a.shop) === key(b.shop) &&
  key(a.maker) === key(b.maker) &&
  a.size === b.size &&
  a.unit === b.unit &&
  a.count === b.count &&
  a.yen === b.yen &&
  a.printedGross === b.printedGross &&
  a.printedNet === b.printedNet &&
  a.dateLabel === b.dateLabel &&
  a.coupon === b.coupon &&
  a.start === b.start &&
  a.end === b.end &&
  a.member === b.member &&
  (a.maxCount || 0) === (b.maxCount || 0) &&
  (a.minSpend || 0) === (b.minSpend || 0) &&
  a.terms === b.terms &&
  a.weekday === b.weekday &&
  a.tax === b.tax;
export function Offers({
  doc,
  source,
  rows,
  family,
  add,
  top,
  persist,
  refresh,
  flyerUntil,
}: Props) {
  const dark = useColorScheme() === "dark",
    color = dark ? "#EEF5FF" : "#132848",
    blue = dark ? "#B6D5FF" : "#1957BF";
  const card = {
    backgroundColor: dark ? "#172C4B" : "white",
    gap: 10,
    padding: 14,
    borderRadius: 16,
  };
  const [busy, setBusy] = useState(""),
    lock = useRef(false),
    alive = useRef(true);
  const [now, tick] = useState(() => japanTime()),
    [target, plan] = useState(""),
    [shop, filter] = useState("");
  const [index, page] = useState(0),
    [entry, choose] = useState(-1),
    [draft, edit] = useState<Form>(),
    [pixels, preview] = useState<Pixels>(),
    [vision, ask] = useState(false);
  const [planned, decide] = useState<Record<string, boolean>>({});
  const [check, confirm] = useState<string[]>([]),
    [single, one] = useState("");
  const current = doc?.pages[index],
    entries = current?.listings ?? [];
  const until = flyerUntil ?? 0;
  const enabled = until * 1000 > Date.now() + 35000;
  const camera = useRef<CameraView>(null);
  const [taking, open] = useState(false),
    [ready, setReady] = useState(false),
    [permission, request] = useCameraPermissions();
  const manual = source === "manual";
  const history = recent(rows, now);
  useEffect(() => {
    alive.current = true;
    const update = () => tick(japanTime());
    const sub = AppState.addEventListener("change", update);
    const timer = setInterval(update, 15000);
    return () => {
      alive.current = false;
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  function back() {
    edit(undefined);
    preview(undefined);
    ask(false);
    one("");
    top();
  }
  function run(label: string, fn: () => Promise<void>) {
    if (lock.current || !alive.current) return;
    lock.current = true;
    setBusy(label);
    void fn()
      .catch((e) => {
        if (label === "AI で解析中") ask(false);
        if (e instanceof Denied || e instanceof Reauthenticate) refresh();
        if (alive.current)
          Alert.alert(
            "処理できません",
            label === "AI で解析中"
              ? "期限・利用枠・接続を確認してください。結果不明でも料金が発生する場合があります。自動再送しません。端末で編集できます。"
              : "画像4 MiB・PDF 8 MiBと5ページまで。形式・読み取り権限・空き容量をご確認ください。手入力もできます。",
          );
      })
      .finally(() => {
        lock.current = false;
        if (alive.current) setBusy("");
      });
  }
  function text(s: string, bold = false) {
    return (
      <Text style={{ color, fontSize: bold ? 19 : 16, fontWeight: bold ? "bold" : "normal" }}>
        {s}
      </Text>
    );
  }
  function btn(s: string, fn: () => void, primary = false, id?: string) {
    return (
      <Pressable
        key={s}
        testID={id}
        accessibilityRole="button"
        disabled={!!busy}
        onPress={fn}
        style={{
          backgroundColor: primary ? "#1957BF" : dark ? "#263F64" : "#E1EEFF",
          borderRadius: 12,
          minHeight: 48,
          justifyContent: "center",
          padding: 12,
        }}
      >
        <Text
          style={{
            color: primary ? "white" : blue,
            fontWeight: "bold",
            textAlign: "center",
            fontSize: 16,
          }}
        >
          {s}
        </Text>
      </Pressable>
    );
  }
  function field(label: string, value: string, change: (s: string) => void, numeric = false) {
    return (
      <View key={label} style={{ gap: 4 }}>
        {text(label)}
        <TextInput
          accessibilityLabel={label}
          testID={label}
          autoCorrect={false}
          autoCapitalize="none"
          keyboardType={numeric ? "numeric" : "default"}
          style={{
            color,
            fontSize: 17,
            borderColor: blue,
            borderWidth: 1,
            borderRadius: 9,
            padding: 10,
            minHeight: 50,
          }}
          value={value}
          onChangeText={change}
        />
      </View>
    );
  }
  async function create(local: boolean, image?: string) {
    const uri = local || image ? null : await device.pickReceipt(true);
    if (!local && !image && !uri) return;
    const file = uri
      ? await device.flyerSource(uri, 0)
      : { data: image ?? "manual", pdf: false, pages: 1 };
    const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, file.data);
    if (!alive.current) return;
    await persist({
      type: "import",
      data: file.data,
      isolatedPdf: file.pdf,
      doc: {
        id: randomUUID(),
        hash,
        pdf: file.pdf,
        expires: Date.now() + 86400000,
        pages: Array.from({ length: file.pages }, () => ({ state: "pending", job: randomUUID() })),
      },
    });
    page(0);
    back();
    decide({});
    confirm([]);
    if (local) {
      choose(-1);
      edit(form(blank));
    }
  }
  if (taking)
    return (
      <View style={card}>
        <CameraView
          ref={camera}
          style={{ height: 300 }}
          onCameraReady={() => setReady(true)}
          onMountError={() => {
            open(false);
            Alert.alert("撮影できません");
          }}
        />
        {ready &&
          btn(
            "撮影する",
            () =>
              run("写真を準備中", async () => {
                const shot = await camera.current?.takePictureAsync({ pictureRef: true });
                if (!shot) throw Error();
                try {
                  const { image } = await device.scanPhoto(shot, true);
                  if (alive.current) {
                    open(false);
                    await create(false, image);
                  }
                } finally {
                  shot.release();
                }
              }),
            true,
          )}
        {btn("撮影をやめる", () => open(false))}
      </View>
    );
  if (busy)
    return (
      <Text accessibilityLiveRegion="polite" style={{ color, fontWeight: "bold", fontSize: 18 }}>
        {busy}
      </Text>
    );
  if (!doc || !source || !current)
    return (
      <View style={card}>
        {text("いつもの買い物と比べる", true)}
        {text("家族の直近90日の購入履歴をこの端末で照合します。")}
        {btn("画像・PDF を選ぶ", () => run("チラシを開いています", () => create(false)), true)}
        {btn("チラシを撮る", () =>
          run("カメラを準備中", async () => {
            if (permission?.granted || (await request()).granted) {
              setReady(false);
              open(true);
            } else Alert.alert("カメラの許可が必要です", "画像を選ぶか手入力でも利用できます。");
          }),
        )}
        {btn("特売を手入力", () => run("準備中", () => create(true)))}
        {text(
          "画像は4 MiB、PDFは8 MiB・5ページまで（Android 11 以上）。原稿と候補はこの端末だけに最長24時間保存。",
        )}
      </View>
    );
  if (Date.now() >= doc.expires) return text("保存期限が過ぎました。家計簿を更新してください。");
  function store(list: Listing[], sent?: true, revision = current?.revision ?? 0) {
    if (!doc) throw Error("No flyer");
    return persist({ type: "listings", id: doc.id, index, revision, entries: list, sent });
  }
  function save(verified: boolean) {
    if (!draft || !doc || !current) return;
    const parsed = savedClipping.safeParse({
      ...draft,
      name: draft.name.trim(),
      shop: draft.shop.trim(),
      terms: draft.terms.trim(),
      maxCount: decimal(draft.maxCount || "0"),
      minSpend: decimal(draft.minSpend || "0"),
      size: decimal(draft.size || "0"),
      count: decimal(draft.count || "0"),
      yen: decimal(draft.yen || "0"),
      printedGross: draft.printedGross ? (printedMoney(draft.printedGross) ?? null) : undefined,
      printedNet: draft.printedNet ? (printedMoney(draft.printedNet) ?? null) : undefined,
      start: date(draft.start),
      end: date(draft.end),
      verified,
    });
    if (!parsed.success || !parsed.data.name || (verified && !valid(parsed.data)))
      return Alert.alert(
        "入力を確認",
        "店名、商品名、税込の合計価格、容量と単位、点数（1〜99）、開始・終了日時、曜日、条件を確認してください。会員条件や購入上限も確認してください。支払額は整数、掲載額は小数第2位まで。クーポンや端数が未確定なら「要確認で保存」を選んでください。",
      );
    const o = parsed.data;
    if (
      doc.pages.some((p, i) =>
        p.listings?.some((v, j) => (index !== i || entry !== j) && same(v, o)),
      )
    )
      return Alert.alert("同じ特売があります");
    const list = [...entries];
    list[entry < 0 ? list.length : entry] = o;
    run("保存中", async () => {
      await store(list);
      back();
    });
  }
  if (draft) {
    const editField = (label: string, k: keyof Form, numeric = false) =>
      field(
        label,
        String(draft[k] ?? ""),
        (s) => edit({ ...draft, [k]: s, ...(k === "name" ? { historyName: undefined } : {}) }),
        numeric,
      );
    function options<K extends "tax" | "unit" | "weekday" | "member">(
      k: K,
      values: NonNullable<Form[K]>[],
    ) {
      return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {values.map((v) =>
            btn(
              (draft?.[k] === v ? "✓ " : "") + v,
              () => draft && edit({ ...draft, [k]: v }),
              draft?.[k] === v,
            ),
          )}
        </View>
      );
    }
    return (
      <View style={card}>
        {text("掲載内容の確認", true)}
        {btn("一覧に戻る", back)}
        {pixels && (
          <>
            <Image
              resizeMode="contain"
              style={{ height: 300 }}
              source={{ uri: "data:image/jpeg;base64," + pixels.image }}
              accessibilityLabel="原稿"
            />
            {text(pixels.raw)}
          </>
        )}
        {editField("商品名", "name")}
        {draft.historyName
          ? btn("履歴の「" + draft.historyName + "」との照合を外す", () =>
              edit({ ...draft, historyName: undefined }),
            )
          : !!key(draft.name) &&
            !history.has(key(draft.name)) &&
            [...history.entries()]
              .filter(
                ([n]) =>
                  key(draft.name).length >= 2 &&
                  n.length >= 2 &&
                  (n.includes(key(draft.name)) || key(draft.name).includes(n)),
              )
              .slice(0, 3)
              .map(([, p]) =>
                btn("履歴の「" + p[0].name + "」と照合", () =>
                  edit({ ...draft, historyName: p[0].name }),
                ),
              )}
        {editField("店舗", "shop")}
        {editField("メーカー", "maker")}
        {editField("1点の容量・個数", "size", true)}
        {options("unit", ["g", "ml", "個", "?"])}
        {editField("セット点数（単品は1）", "count", true)}
        {draft.dateLabel && text("紙面の候補 ・ " + draft.dateLabel + "（日時を確認）")}
        {editField("掲載税抜額（任意）", "printedNet", true)}
        {editField("掲載税込額（任意・小数可）", "printedGross", true)}
        {text(
          "下の価格はセット全体の金額です。税込の支払額が不明なときは空欄で「要確認で保存」。小数は自動で丸めません。",
        )}
        {editField("セット全体の価格（円）", "yen", true)}
        {options("tax", ["税込", "税別", "?"])}
        {text("日本時間　例 2027-01-02 09:00")}
        {btn("今日一日を指定", () =>
          edit({
            ...draft,
            start: now.slice(0, 10) + "T00:00",
            end: now.slice(0, 10) + "T23:59",
            weekday: "毎日",
          }),
        )}
        {editField("開始", "start")}
        {editField("終了", "end")}
        {text("対象曜日")}
        {options("weekday", ["毎日", "月", "火", "水", "木", "金", "土", "日", "?"])}
        {text("会員条件")}
        {options("member", ["会員限定", "制限なし", "?"])}
        {editField("購入上限（点・制限なしは空欄）", "maxCount", true)}
        {editField("ほかに必要な購入額（円）", "minSpend", true)}
        {editField("併買などの条件", "terms")}
        {btn("ほかの条件なし", () => edit({ ...draft, terms: "条件なし" }))}
        {draft.coupon
          ? text("クーポンの可能性があります。要確認で保存し、節約額の計算から外します。")
          : btn("原稿と照合して保存", () => save(true), true)}
        {btn("要確認で保存", () => save(false))}
        {entry >= 0 &&
          btn("この商品を外す", () =>
            run("削除中", async () => {
              await store(entries.filter((_, j) => entry !== j));
              back();
            }),
          )}
      </View>
    );
  }
  if (pixels) {
    const image = pixels.image;
    return (
      <View style={card}>
        {btn("一覧に戻る", back)}
        {vision ? (
          <>
            {text(
              "選んだ範囲の画像だけを Cloudflare AI Gateway 経由で Azure GPT-6 Luna に送ります。一時保持と費用の可能性があります。個人情報は黒塗りしてください。購入履歴は送りません。",
            )}
            <Photo
              busy={!!busy}
              original={image}
              offline={false}
              allowLocal
              accept={(png, local) =>
                run(local ? "端末で読取中" : "AI で解析中", async () => {
                  if (local) {
                    const raw = await device.readPrepared(png);
                    const list = [...entries];
                    for (const o of hints(raw, ""))
                      if (list.length < 20 && !list.some((a) => same(a, o))) list.push(o);
                    await store(list);
                    back();
                    return;
                  }
                  if (
                    !enabled ||
                    current.sent ||
                    !current.job ||
                    AppState.currentState !== "active"
                  )
                    throw Error();
                  const revision = current.revision ?? 0;
                  await store(entries, true);
                  if (!alive.current) return;
                  if (Date.now() + 35000 >= Math.min(doc.expires, until * 1000))
                    throw Error("expired");
                  if (AppState.currentState !== "active") throw Error("paused");
                  const result = await api("/families/" + family + "/luna", "POST", {
                    job: current.job,
                    mode: "image",
                    mime: "image/png",
                    image: png,
                    consent: "flyer-image-v1",
                  });
                  if (result.job !== current.job || !alive.current) throw Error();
                  const list = [...entries];
                  for (const v of flyerResult.parse(result.candidate).products) {
                    const o = { ...v, verified: false };
                    if (list.length < 20 && !list.some((a) => same(a, o))) list.push(o);
                  }
                  await store(list, undefined, revision + 1);
                  back();
                })
              }
            />
          </>
        ) : (
          <>
            <Image
              source={{ uri: "data:image/jpeg;base64," + image }}
              style={{ height: 410 }}
              resizeMode="contain"
              accessibilityLabel="元ページ"
            />
            {text(pixels.raw || "読み取りなし")}
            {enabled &&
              !current.sent &&
              entries.length < 20 &&
              btn("画像を加工して AI に相談", () => {
                ask(true);
                top();
              })}
            {current.sent && text("AI 送信手続き済み。結果不明でも再送しません。")}
            {entries.map((o, i) =>
              btn("訂正 " + (i + 1) + " " + (o.name || "商品名を確認"), () => {
                choose(i);
                edit(form(o));
                top();
              }),
            )}
            {entries.length < 20 &&
              btn("このページに商品を追加", () => {
                choose(-1);
                edit(form(blank));
                top();
              })}
          </>
        )}
      </View>
    );
  }
  const listings = doc.pages
    .flatMap((p, i) =>
      (p.listings ?? []).map((o, j) => {
        const id = JSON.stringify([doc.id, i, j, o]),
          q = single === id ? 1 : o.count;
        return {
          i,
          j,
          id,
          o,
          q,
          ...evaluate(o, history, now, date(target) || now, q, check.includes(id), planned[id]),
        };
      }),
    )
    .filter((v) => key(v.o.shop).includes(key(shop)))
    .sort((a, b) => savingsFirst(a, b) || a.o.end.localeCompare(b.o.end));
  function read(i: number) {
    if (!source || !doc) return;
    page(i);
    run("端末でページを読み取り中", async () => {
      const pic = await device.flyerPage(source, doc.pdf, i);
      if (!alive.current) return;
      if (!doc.pages[i].listings)
        await persist({
          type: "listings",
          id: doc.id,
          index: i,
          revision: 0,
          entries: hints(pic.raw, pic.positions, pic.columns),
        });
      preview(pic);
      top();
    });
  }
  return (
    <>
      {listings[0]?.tier === 0 && (
        <View style={card}>
          {text("いちばんお得", true)}
          {listings[0].conditional &&
            text("予定の品だけで条件を満たす場合の商品単体の差額です。追加購入費は含みません。")}
          {text(
            listings[0].o.name +
              " ・ " +
              listings[0].o.shop +
              "　予想節約額 " +
              listings[0].difference +
              "円",
            true,
          )}
        </View>
      )}
      <View style={card}>
        {text("チラシ ・ " + doc.pages.length + "ページ", true)}
        {text("原稿と候補は端末に最長24時間。要確認の候補は原稿と照合してください。")}
        {doc.pages.map((p, i) => (
          <View key={p.job} style={{ gap: 6 }}>
            {!manual &&
              btn(
                i + 1 + "ページ" + (p.listings ? "の原稿を確認" : "を端末で読む"),
                () => read(i),
                !p.listings,
              )}
            {(p.listings?.length ?? 0) < 20 &&
              btn(i + 1 + "ページに手入力", () => {
                page(i);
                choose(-1);
                edit(form(blank));
                top();
              })}
          </View>
        ))}
        {btn("チラシと候補を削除", () =>
          Alert.alert("端末から削除しますか？", "追加済みの買い物リストは残ります。", [
            { text: "戻る" },
            {
              text: "削除",
              onPress: () =>
                run("削除中", async () => {
                  await persist({ type: "remove", id: doc.id });
                  filter("");
                  back();
                }),
            },
          ]),
        )}
      </View>
      {!!doc.pages.some((p) => p.listings?.length) && (
        <>
          {text("お得な順 ・ 直近90日", true)}
          {text(
            "確認済みの予想節約額が大きい順。同額ならよく買う順です。中央値と最安は会計ごとに税込総額を総容量で割った単価から求めます。",
          )}
          {field("店舗で絞り込む", shop, filter)}
          {field("買い物日時（空欄は今）", target, (s) => {
            plan(s);
            decide({});
            confirm([]);
          })}
          {text(
            "税込単価で比較。メーカー・規格は履歴だけでは判別できません。3回未満や別容量は参考です。",
          )}
        </>
      )}
      {listings.map(
        ({
          o,
          i,
          j,
          id,
          q,
          frequency,
          min,
          median,
          unit,
          price,
          difference,
          reason,
          conditional,
          compatible,
        }) => {
          const added = rows.some(
            (r) => r.value.kind === "item" && !r.value.done && key(r.value.name) === key(o.name),
          );
          return (
            <View key={id} style={card}>
              {text(
                (o.name || "商品名を確認") +
                  "　" +
                  (o.yen ? o.yen + "円 ・ " + o.tax : "支払額未確認"),
                true,
              )}
              {o.coupon && text("クーポンの可能性 ・ 比較対象外")}
              {o.printedNet && text("掲載税抜 " + o.printedNet + "円")}
              {o.printedGross &&
                text("掲載税込 " + o.printedGross + "円" + (!o.yen ? " ・ 参考" : ""))}
              {o.dateLabel && text("紙面の候補 ・ " + o.dateLabel)}
              {text(
                o.shop +
                  "　" +
                  o.maker +
                  "　" +
                  (i + 1) +
                  "ページ" +
                  (o.position !== undefined ? " 上から" + o.position + "%" : ""),
              )}
              {text(
                (o.size || "?") +
                  o.unit +
                  " × " +
                  o.count +
                  "点 ・ " +
                  o.weekday +
                  "　" +
                  (o.terms || "条件不明"),
              )}
              {text([o.start, o.end].map((v) => v.replace("T", " ") || "日時不明").join(" 〜 "))}
              {o.historyName && text("照合先 ・ " + o.historyName)}
              {text(
                [
                  o.member && o.member !== "?" ? o.member : "会員条件未確認",
                  o.maxCount ? o.maxCount + "点まで" : "",
                  o.minSpend ? "他に" + o.minSpend + "円以上" : "",
                ]
                  .filter(Boolean)
                  .join(" ・ "),
              )}
              {text(
                difference === null
                  ? reason
                  : difference > 0
                    ? "条件確認済み ・ お買い得"
                    : "同額または割高",
                true,
              )}
              {!!frequency &&
                text(
                  frequency +
                    "回購入　中央値 " +
                    median.toFixed(1) +
                    "円　最安 " +
                    min.toFixed(1) +
                    "円 / " +
                    unit +
                    o.unit,
                )}
              {price !== null &&
                q === o.count &&
                text("掲載単価 " + price.toFixed(1) + "円 / " + unit + o.unit)}
              {compatible.slice(0, 3).map((p) => (
                <View key={p.id}>
                  {text(
                    p.date +
                      " " +
                      p.shop +
                      " " +
                      p.name +
                      " " +
                      "合計" +
                      p.capacity +
                      o.unit +
                      " ・ " +
                      p.quantity +
                      "点" +
                      "　" +
                      p.yen +
                      "円",
                  )}
                </View>
              ))}
              {o.count > 1 &&
                btn(q === 1 ? "セットで買う" : "1点だけ買う", () => {
                  one(q === 1 ? "" : id);
                  confirm((old) => old.filter((k) => k !== id));
                })}
              {conditional &&
                text("差額はこの商品と過去の単価の比較です。併買や追加購入の費用は含みません。")}
              {reason === "同一商品・条件の確認待ち" &&
                btn("同じ商品で購入条件を満たす", () => {
                  decide((old) => {
                    const next = { ...old };
                    delete next[id];
                    return next;
                  });
                  confirm((old) => [...old, id]);
                  if (!conditional) top();
                })}
              {reason === "購入予定の確認待ち" && (
                <>
                  {text("元から買う予定の品と数量だけで条件を満たしますか？")}
                  {btn("はい、追加支出なし", () => {
                    decide((old) => ({ ...old, [id]: true }));
                    top();
                  })}
                  {btn("追加購入が必要", () => decide((old) => ({ ...old, [id]: false })))}
                </>
              )}
              {reason === "追加支出あり ・ 比較対象外" &&
                btn("購入予定を見直す", () => confirm((old) => old.filter((k) => k !== id)))}
              {difference !== null &&
                text(
                  difference > 0
                    ? "予想節約額 " + difference + "円"
                    : difference === 0
                      ? "普段と同額"
                      : -difference + "円高い",
                  true,
                )}
              {difference !== null &&
                btn("購入条件の確認を解除", () => confirm((old) => old.filter((k) => k !== id)))}
              {btn("編集する", () => {
                page(i);
                choose(j);
                edit(form(o));
                top();
              })}
              {added
                ? text("買い物リストに追加済み")
                : !!key(o.name) &&
                  btn("品名と数量だけリストに追加", () => add(o.name, q || 1), true)}
            </View>
          );
        },
      )}
    </>
  );
}
