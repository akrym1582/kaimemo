import { sampleConversion } from "./samples";
import { mode } from "./mode";
import { extractOffer } from "@kaimemo/domain";
import { useShare } from "./share";
import { offerSchema, type Flyer, type Row, type Offer } from "@kaimemo/contracts";
import { allowedFlyer, compareOffer, japanTime, matchKey } from "@kaimemo/domain";
import { useEffect, useRef, useState } from "react";
import { View, Text, Image, Pressable, Alert, useColorScheme, AppState } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { requireNativeModule } from "expo";
import * as Crypto from "expo-crypto";
import type { FlyerEdit } from "./flyers";
import { api, Denied, Reauthenticate, Conflict, Missing } from "./session";

type Source = { data: string; pdf: boolean; pages: number };
type Pixels = { image: string; raw: string; positions: string };
const device = requireNativeModule<{
  sampleAsset(flyer: boolean): Promise<string>;
  pickReceipt(flyer: boolean): Promise<string | null>;
  flyerSource(uri: string | null, version: number): Promise<Source>;
  flyerPage(data: string, pdf: boolean, index: number): Promise<Pixels>;
  scanPhoto(photo: unknown): Promise<Pixels>;
}>("KaimemoDevice");
const pause = () => new Promise((resolve) => setTimeout(resolve, 750));
const stamp = (s: string) => s.replace("T", " ") || "不明";
const icon = (name: string) =>
  ({ ヨーグルト: "🥣", 食パン: "🍞", 牛乳: "🥛", たまご: "🥚", 洗剤: "🧴" })[name] ?? "🛍️";
const price = (o: Offer) =>
  o.yen ? (o.count > 1 ? `${o.count}点で${o.yen}円` : `${o.yen}円`) : "価格要確認";
import { Offers as Deals } from "./Deals";
export function Offers(props: Parameters<typeof Legacy>[0]) {
  const [active, set] = useState(false);
  if (active) return <Deals {...props} flyerUntil={Number.MAX_SAFE_INTEGER} />;
  return (
    <>
      {mode === "e2e" && props.doc?.pages.length === 1 && props.doc.pages[0].state === "ready" && (
        <Pressable accessibilityRole="button" onPress={() => set(true)}>
          <Text style={{ color: "#1957BF", padding: 16 }}>家族版で比較</Text>
        </Pressable>
      )}
      <Legacy {...props} />
    </>
  );
}
function Legacy({
  family,
  doc,
  source,
  rows,
  persist,
  add,
  top,
  refresh,
}: {
  flyerUntil?: number;
  family: string;
  doc?: Flyer;
  source?: string;
  rows: Row[];
  persist: (e: FlyerEdit) => Promise<void>;
  add: (s: string, n: number) => void;
  top: () => void;
  refresh: () => void;
}) {
  const demo = mode === "demo" || mode === "offline";
  const dark = useColorScheme() === "dark",
    ink = dark ? "#EEF5FF" : "#132848",
    blue = dark ? "#ABCCFF" : "#1957BF";
  const card = {
    padding: 15,
    gap: 10,
    backgroundColor: dark ? "#172C4B" : "#fff",
    borderRadius: 18,
  };
  const row = { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" } as const;
  const [busy, progress] = useState(""),
    [error, warn] = useState(""),
    { version, cancel } = useShare();
  const shared = version > 0;
  const [camera, open] = useState(false),
    [ready, setReady] = useState(false),
    [permission, request] = useCameraPermissions();
  const cameraView = useRef<CameraView>(null),
    active = useRef(true),
    lock = useRef(false);
  const [detail, select] = useState(-1),
    [preview, show] = useState(""),
    [checked, check] = useState(false),
    [qty, quantity] = useState(1);
  const [when, setWhen] = useState(() => japanTime()),
    [tomorrow, next] = useState(false),
    [store, filter] = useState("");
  const target = tomorrow
    ? `${japanTime(new Date(Date.parse(`${when}+09:00`) + 86400000)).slice(0, 10)}T12:00`
    : when;
  useEffect(() => {
    if (doc?.id) return;
    select(-1);
    show("");
    check(false);
    filter("");
    next(false);
  }, [doc?.id]);
  const root = `/families/${family}/receipts`;
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setWhen(japanTime());
      }
    });
    const tick = setInterval(() => setWhen(japanTime()), 15000);
    return () => {
      active.current = false;
      sub.remove();
      clearInterval(tick);
    };
  }, []);
  function note(s: string, big = false) {
    return (
      <Text style={{ color: ink, fontWeight: big ? "bold" : "normal", fontSize: big ? 19 : 15 }}>
        {s}
      </Text>
    );
  }
  function alert(s: string) {
    return (
      <Text
        accessibilityLiveRegion="polite"
        style={{
          backgroundColor: "#FFF0D8",
          borderRadius: 12,
          color: "#883904",
          padding: 12,
          fontWeight: "bold",
        }}
      >
        {s}
      </Text>
    );
  }
  function button(label: string, fn: () => void, main = false, id = label) {
    return (
      <Pressable
        key={id}
        testID={id}
        accessibilityRole="button"
        disabled={!!busy}
        onPress={fn}
        style={{
          minHeight: 50,
          padding: 12,
          borderRadius: 14,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: main ? "#1957BF" : dark ? "#233E69" : "#E1EEFF",
        }}
      >
        <Text style={{ fontSize: 16, fontWeight: "bold", color: main ? "white" : blue }}>
          {label}
        </Text>
      </Pressable>
    );
  }
  function run(label: string, fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    progress(label);
    warn("");
    void fn()
      .catch((e) => {
        if (e instanceof Denied || e instanceof Reauthenticate) refresh();
        warn(
          e instanceof Error && e.message === "duplicate"
            ? "このチラシは取込済みです。"
            : demo
              ? "読み取れません。端末の空き容量を確認し、もう一度お試しください。"
              : label === "共有を確認中"
                ? "処理できません。ファイル形式と読み取り許可を確認し、共有し直してください。"
                : "処理できません。接続、形式、利用枠を確認して再試行してください。",
        );
      })
      .finally(() => {
        lock.current = false;
        if (active.current) {
          progress("");
          if (label !== "元ページを表示中") top();
        }
      });
  }
  async function load(file: Source) {
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, file.data);
    if (doc?.hash === hash) throw Error("duplicate");
    if (!active.current || doc) return;
    const record: Flyer = {
      id: Crypto.randomUUID(),
      hash,
      pdf: file.pdf,
      expires: Date.now() + 86400000,
      pages: Array.from({ length: file.pages }, () => ({
        job: Crypto.randomUUID(),
        state: "pending",
      })),
    };
    await persist({ type: "import", doc: record, data: file.data });
    await read(record, file.data);
  }
  async function read(d: Flyer, data: string) {
    for (const [index, p] of d.pages.entries()) {
      if (!active.current) return;
      if (p.text) continue;
      progress(`${index + 1} / ${d.pages.length} ページを端末で認識中`);
      let page: typeof p;
      try {
        const pixels = await device.flyerPage(data, d.pdf, index);
        if (!pixels.raw.trim()) throw Error();
        page = { ...p, state: "read", ...allowedFlyer(pixels.raw, pixels.positions) };
      } catch {
        page = { ...p, state: "failed" };
      }
      if (active.current) {
        await persist({ type: "page", id: d.id, index, page });
        if (demo && page.text) await analyze({ ...d, pages: [page] }, 0);
      }
    }
  }
  async function analyze(d: Flyer, index: number) {
    const page = d.pages[index];
    if (!page.text || page.state === "ready" || page.state === "ended") return;
    try {
      if (demo) {
        const offer = offerSchema.parse(extractOffer(page.text));
        await persist({ type: "page", id: d.id, index, page: { ...page, state: "ready", offer } });
        return;
      }
      await api(root, "POST", { job: page.job, text: { flyer: page.text } });
      for (let n = 0; n < 30; n++) {
        await pause();
        if (!active.current) return;
        const result = await api(`${root}/${page.job}`);
        if (result.state === "review") {
          if (active.current)
            await persist({
              type: "page",
              id: d.id,
              index,
              page: { ...page, state: "ready", offer: offerSchema.parse(result.candidate) },
            });
          return;
        }
        if (["cancelled", "failed"].includes(result.state)) throw new Missing();
      }
      throw Error();
    } catch (e) {
      if (e instanceof Reauthenticate || e instanceof Denied) throw e;
      const ended = e instanceof Missing || e instanceof Conflict;
      if (active.current)
        await persist({
          type: "page",
          id: d.id,
          index,
          page: { ...page, state: ended ? "ended" : "failed" },
        });
      if (ended) return;
      throw e;
    }
  }
  const info = (
    <>
      {busy && alert(busy)}
      {error && alert(error)}
    </>
  );
  if (demo && (!doc || !source))
    return (
      <>
        {info}
        <View style={card}>
          {note("見本チラシ", true)}
          {note(
            "端末で日本語を読み取り、模擬解析します。見本の購入履歴と容量あたりの価格を比べてみましょう。",
          )}
          {button(
            "見本チラシを解析",
            () =>
              run("端末で読み取り中…", async () =>
                load({ data: await device.sampleAsset(true), pdf: false, pages: 1 }),
              ),
            true,
          )}
        </View>
      </>
    );
  if (!doc || !source)
    return (
      <>
        {note("特売", true)}
        {info}
        {shared && (
          <View style={card}>
            {alert("共有されたファイルがあります。最新の1件をこの家族で取り込みます。")}
            {button(
              "共有チラシを開く",
              () => run("共有を確認中", async () => load(await device.flyerSource(null, version))),
              true,
            )}
            {button("共有を取り消す", () => {
              cancel();
            })}
          </View>
        )}
        {camera ? (
          <>
            <CameraView
              ref={cameraView}
              style={{ height: 280 }}
              facing="back"
              onCameraReady={() => setReady(true)}
              onMountError={() => {
                open(false);
                warn("カメラを起動できません");
              }}
            />
            {ready &&
              button(
                "撮影する",
                () =>
                  run("画像を確認中", async () => {
                    const photo = await cameraView.current?.takePictureAsync({ pictureRef: true });
                    if (!photo) throw Error();
                    try {
                      const { image } = await device.scanPhoto(photo);
                      open(false);
                      await load({ data: image, pdf: false, pages: 1 });
                    } finally {
                      photo.release();
                    }
                  }),
                true,
              )}
            {button("撮影をやめる", () => open(false))}
          </>
        ) : (
          <>
            <View style={card}>
              {note("今週のチラシ", true)}
              {note("家族の購入履歴と比較します。合成画像・PDF 専用です。")}
              {button(
                "画像・PDF を選ぶ",
                () =>
                  run("ファイルを確認中", async () => {
                    const uri = await device.pickReceipt(true);
                    if (uri && active.current) await load(await device.flyerSource(uri, 0));
                  }),
                true,
              )}
              {button("チラシを撮る", () =>
                run("カメラを準備中", async () => {
                  if (permission?.granted || (await request()).granted) {
                    setReady(false);
                    open(true);
                  } else warn("カメラを許可するか画像を選んでください");
                }),
              )}
            </View>
            {note(
              "Android の共有からも開けます。4 MiB・5ページまで。PDF は Android 11 以降。原本はこの端末で24時間保存します。",
            )}
          </>
        )}
      </>
    );
  const page = doc.pages[detail],
    o = page?.offer;
  function compare(a: Offer, q: number, c = false) {
    // Preserve the real publication window. Show the arithmetic separately after expiry.
    return compareOffer(a, rows, target, q, c, when);
  }
  if (o) {
    const v = compare(o, qty, checked);
    const practice = demo && v.price === null ? sampleConversion(o) : null;
    const exists = rows.some(
      (r) =>
        r.value.kind === "item" && !r.value.done && matchKey(r.value.name) === matchKey(o.name),
    );
    const unit = o.unit === "個" ? "1個" : `100${o.unit}`;
    return (
      <>
        {button("特売一覧へ", () => {
          select(-1);
          show("");
          top();
        })}
        {info}
        {exists && alert("買い物リストに追加済み")}
        <View style={card}>
          {note(`${icon(o.name)}  ${o.name || "商品要確認"}  ${o.size || "?"}${o.unit}`, true)}
          {note([o.shop, o.maker].join(" ・ "))}
          {note(`税込 ${price(o)}`, true)}
          {alert(
            "購入条件　" +
              (o.conditions.join(" ・ ") || "要確認") +
              "\n" +
              stamp(o.start) +
              " 〜 " +
              stamp(o.end),
          )}
          {note(`掲載 ${stamp(o.published)}`)}
          {o.unknown
            ? alert("要確認 ・ 原本で条件をご確認ください")
            : !v.eligible
              ? alert("対象日時外 ・ 割安判定なし")
              : null}
          {o.count > 1 && (
            <View style={row}>
              {button("1点", () => quantity(1), qty === 1)}
              {button(`${o.count}点`, () => quantity(o.count), qty === o.count)}
            </View>
          )}
          {qty !== o.count && alert("単品価格は別途確認してください")}
          {v.conditional &&
            button(
              checked ? "✓ 条件を確認済み" : "購入条件を満たす",
              () => check(!checked),
              checked,
            )}
          {v.difference !== null &&
            note(
              v.difference > 0
                ? v.reference
                  ? `参考差額 ${Math.floor(v.difference + 1e-7)}円`
                  : `予想 ${Math.floor(v.difference + 1e-7)}円お得`
                : "普段より割安ではありません",
              !v.reference,
            )}
        </View>
        <View style={card}>
          {note("普段の価格の根拠", true)}
          {note("履歴にメーカー・JANがなく、同名の別ブランドを含む可能性があります。")}
          {note(`直近90日 ・ ${v.n}件 ${v.reference ? "参考値" : ""}`)}
          {note(
            v.median > 0
              ? `${unit}あたり 中央値${v.median.toFixed(1)}円 ・ 最安${v.min.toFixed(1)}円`
              : "比較できる履歴がありません",
          )}
          {practice && (
            <>
              {note("見本の換算練習 ・ 割安判定なし", true)}
              {note(`見本の購入 400g ・ 100gあたり${practice.baseline.toFixed(1)}円`)}
              {note(`チラシ ${o.size}g ・ 100gあたり${practice.price.toFixed(1)}円`)}
            </>
          )}
          {v.price !== null && note(`今回 ${unit}あたり${v.price.toFixed(1)}円`)}
          {v.otherSize && alert("容量違いの比較候補")}
          {v.history.slice(0, 3).map((l) => (
            <Text key={l.lineId} style={{ color: ink }}>
              {l.date}　{l.shop}　{l.size}
              {l.unit} ×{l.quantity}　{l.yen}円
            </Text>
          ))}
        </View>
        {preview
          ? button("元ページを閉じる", () => show(""))
          : button(`元ページを見る ・ ${detail + 1}ページ`, () =>
              run("元ページを表示中", async () =>
                show((await device.flyerPage(source, doc.pdf, detail)).image),
              ),
            )}
        {preview && (
          <View style={card}>
            {note(`商品名の位置 ・ 上から約${page.position}%`)}
            <Image
              resizeMode="contain"
              style={{ height: 425 }}
              source={{ uri: `data:image/jpeg;base64,${preview}` }}
              accessibilityLabel="チラシ原本"
            />
          </View>
        )}
        {note("リストには商品名と数量のみ追加します。価格や条件は引き継ぎません。")}
        {exists ? null : o.name && button("買い物リストに追加", () => add(o.name, qty), true)}
      </>
    );
  }
  const ranked = doc.pages
    .flatMap((p, i) => (p.offer ? [{ i, a: p.offer, v: compare(p.offer, p.offer.count) }] : []))
    .sort((a, b) => b.v.score - a.v.score || a.a.end.localeCompare(b.a.end));
  return (
    <>
      {note("特売", true)}
      {info}
      {note(`チラシ ${doc.pages.length}ページ ・ 解析済み ${ranked.length}件`)}
      {shared && (
        <>
          {alert("別の共有があります。現在の原本を削除するまで取り込みません。")}
          {button("共有を取り消す", () => {
            cancel();
          })}
        </>
      )}
      {doc.pages.map(
        (p, i) =>
          p.state !== "ready" && (
            <View style={card} key={p.job}>
              {note(
                `${i + 1}ページ ・ ${p.state === "ended" ? "解析終了" : p.state === "failed" ? "失敗" : p.text ? (demo ? "模擬解析前" : "送信前") : "未読"}`,
                true,
              )}
              {p.state === "ended" ? (
                alert(
                  "期限切れ・試行上限・利用枠などで終了しました。他のページはそのまま使えます。",
                )
              ) : p.text ? (
                <>
                  {note(demo ? "端末内の模擬解析" : "AI に送る内容（試験用）")}
                  {note(
                    p.text
                      .map((l) => l.replace(/(\d{4}\/\d\d\/\d\d)(\d\d:\d\d)/, "$1 $2"))
                      .join("　"),
                  )}
                  {button(
                    `${i + 1}ページを${p.state === "failed" ? "再試行" : "解析"}`,
                    () => run("解析中", () => analyze(doc, i)),
                    true,
                  )}
                </>
              ) : (
                button(
                  "未読ページを再読込",
                  () => run("読込中", () => read(doc, source)),
                  false,
                  `read${i}`,
                )
              )}
            </View>
          ),
      )}
      {!!ranked.length && (
        <>
          {!demo && (
            <View style={row}>
              {button("今日", () => next(false), !tomorrow)}
              {button("明日 12時", () => next(true), tomorrow)}
              {button(store || "全店舗", () => {
                const stores = ["", ...new Set(ranked.map((x) => x.a.shop).filter(Boolean))];
                filter(stores[(stores.indexOf(store) + 1) % stores.length]);
              })}
            </View>
          )}
          {note("同名別ブランドの可能性あり ・ 履歴のメーカーとJANは未登録")}
          {note(`対象 ${stamp(target)} ・ よく買う順`)}
          {ranked
            .filter((x) => !store || x.a.shop === store)
            .map(({ a, i, v }) => (
              <Pressable
                accessibilityRole="button"
                testID={`offer${i}`}
                key={doc.pages[i].job}
                style={card}
                onPress={() => {
                  select(i);
                  check(false);
                  quantity(a.count);
                  top();
                }}
              >
                <View style={row}>
                  <Text
                    style={{
                      fontSize: 30,
                      backgroundColor: "#FFF0D8",
                      padding: 8,
                      borderRadius: 12,
                    }}
                  >
                    {icon(a.name)}
                  </Text>
                  {note(`${a.name || "要確認"} ${a.size || "?"}${a.unit}`, true)}
                  <Text style={{ color: blue, fontSize: 20, fontWeight: "bold" }}>{price(a)}</Text>
                </View>
                {note(
                  `${a.shop} ・ 購入${v.n}回${v.reference ? "（参考）" : ""} ・ ${i + 1}ページ`,
                )}
                {note(`${stamp(a.start)} 〜 ${stamp(a.end)}`)}
                {a.unknown
                  ? alert("条件要確認")
                  : !v.eligible
                    ? alert("対象日時外")
                    : v.conditional
                      ? alert(a.conditions.join(" ・ "))
                      : note(
                          v.difference === null
                            ? "履歴不足"
                            : v.difference > 0
                              ? v.reference
                                ? `参考差額 ${Math.floor(v.difference + 1e-7)}円`
                                : `予想 ${Math.floor(v.difference + 1e-7)}円お得`
                              : "割安ではありません",
                        )}
              </Pressable>
            ))}
        </>
      )}
      {button("チラシを削除", () =>
        Alert.alert("端末のチラシと候補を削除しますか？", "買い物リストは残ります。", [
          { text: "戻る" },
          {
            text: "削除",
            onPress: () =>
              run("削除中", async () => {
                await persist({ type: "remove", id: doc.id });
                if (!demo)
                  for (const p of doc.pages)
                    void api(`${root}/${p.job}/cancel`, "POST").catch(() => {});
              }),
          },
        ]),
      )}
    </>
  );
}
