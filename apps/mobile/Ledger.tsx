import { copy } from "./copy";
import {
  type Entry,
  type Operation,
  operation,
  type Purchase,
  type Row,
  type ReceiptReview,
} from "@kaimemo/contracts";
import { amount, monthly, overlay, prices, productKey, tokyoMonth } from "@kaimemo/domain";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  AppState,
  BackHandler,
  Image,
  Keyboard,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import useSWR from "swr";
import { manualOnly, mode, owner } from "./mode";
import { Offers } from "./Offers";
import type { Book } from "./outbox";
import { visibleProductNames } from "./shared-product-names";
import { displayedNames } from "./product-names";
import { Receipt } from "./Receipt";
import { receiptId, seedId } from "./samples";
import { useShare } from "./share";
import { synchronizer } from "./sync";
import { icons, tabs } from "./tabs";

const line = () => ({ name: "", quantity: "1", yen: "", size: "1", unit: "個" });
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
function form(row?: Row) {
  const p = row?.value.kind === "purchase" ? row.value : null;
  return {
    id: row?.id ?? randomUUID(),
    base: row?.version ?? 0,
    date: p?.date ?? today(),
    shop: p?.shop ?? "",
    lines: p
      ? p.lines.map((l) => ({
          ...l,
          quantity: String(l.quantity),
          yen: String(l.yen),
          size: String(l.size),
        }))
      : [line()],
  };
}
const money = (n: number) => `${n.toLocaleString("ja-JP")} 円`;
const numeric = (s: string) =>
  /^\d+$/.test(s.normalize("NFKC")) ? Number(s.normalize("NFKC")) : NaN;
type Props = {
  splitUntil?: number;
  flyerUntil?: number;
  analysisUntil?: number;
  family: string | null;
  name: string;
  start: boolean;
  close: () => void;
};
export function Ledger({
  family,
  name,
  start,
  close,
  splitUntil,
  flyerUntil,
  analysisUntil,
}: Props) {
  const demo = mode === "demo" || mode === "offline";
  const incoming = useShare();
  const dark = useColorScheme() === "dark";
  const ink = dark ? "#EDF4FF" : "#132848",
    bg = dark ? "#0D1D33" : "#F5F8FE",
    blue = dark ? "#AED1FF" : "#1957BF";
  const card = {
    backgroundColor: dark ? "#172C4B" : "white",
    padding: 16,
    gap: 12,
    borderRadius: 18,
  };
  const title = { color: ink, fontWeight: "bold", fontSize: 21 } as const;
  const [book, show] = useState<Book>();
  const [blocked, block] = useState("");
  const [worker] = useState(() =>
    synchronizer(family, show, (failed) => {
      show(undefined);
      block(
        failed
          ? "端末データの消去を再試行してください"
          : "権限がありません。家族と端末で再接続してください",
      );
    }),
  );
  const [instance] = useState(() => randomUUID());
  const { error, mutate, isValidating } = useSWR(
    ["ledger", family, instance],
    async () => {
      try {
        await worker.submit(true);
      } catch (failure) {
        // Fixed marker only in the synthetic update test. Never record the payload or exception.
        if (owner && mode === "manual") console.error("LedgerPollFailed");
        throw failure;
      }
      return true;
    },
    {
      refreshInterval: family && !blocked ? 15000 : 0,
      shouldRetryOnError: !!family && !blocked,
      errorRetryInterval: 10000,
      dedupingInterval: 500,
    },
  );
  const [draft, set] = useState(() => (start ? form() : undefined));
  const [existing, editing] = useState<Row>();
  const [detail, view] = useState<string>();
  const [month, select] = useState(() => tokyoMonth(new Date()));
  const [cameraStart, camera] = useState(false);
  const [tab, go] = useState("ホーム");
  const [filter, search] = useState("");
  const [item, itemName] = useState("");
  const [qty, quantity] = useState("1");
  const [busy, saving] = useState(false);
  const lock = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const rows = book ? overlay(book.rows, book.queue) : [];
  const items = rows.filter((r) => r.value.kind === "item");
  const purchases = rows
    .filter((r) => r.value.kind === "purchase" && r.value.date.startsWith(month))
    .reverse();
  const corrected = new Map(book?.receiptNameHistory?.map((e) => [e.id, e]));
  const localLabels = new Map<string, string>(
    rows.flatMap((row) => {
      const labels = displayedNames(row, corrected.get(row.id));
      return labels
        ? [...labels].map(([index, m]) => [`${row.id}-${index}`, m.display] as const)
        : [];
    }),
  );
  const history = prices(rows).map((l) => {
    const label = localLabels.get(l.lineId);
    return label ? { ...l, name: label, key: productKey(label) } : l;
  });
  async function leave() {
    if (lock.current) return;
    lock.current = true;
    await worker.stop();
    close();
  }
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void mutate();
    });
    return () => {
      sub.remove();
      void worker.stop();
    };
  }, [worker, mutate]);
  useEffect(() => {
    if (tab !== "特売") return;
    // Android can leave a newly focused offer input behind the numeric keyboard.
    // Measure after the IME resize and leave room for the tabs and field label.
    const ime = Keyboard.addListener("keyboardDidShow", () => {
      const list = scroll.current;
      requestAnimationFrame(() => {
        const input = TextInput.State.currentlyFocusedInput();
        if (list && list === scroll.current && input)
          list.getScrollResponder().scrollResponderScrollNativeHandleToKeyboard(input, 148, true);
      });
    });
    return () => ime.remove();
  }, [tab]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!lock.current) {
        // A late Android back event during IME teardown must not discard a draft.
        if ((existing || draft || tab === "特売") && TextInput.State.currentlyFocusedInput()) {
          Keyboard.dismiss();
          return true;
        }
        if (existing && !blocked) editing(undefined);
        else if (draft && !blocked) set(undefined);
        else if (demo) {
          if (tab === "ホーム") return false;
          go("ホーム");
        } else void leave();
      }
      return true;
    });
    return () => sub.remove();
  });
  function action(
    label: string,
    fn: () => void,
    style: "main" | "sub" | "danger" = "sub",
    key = label,
  ) {
    return (
      <Pressable
        key={key}
        testID={key === "receipt-edit" ? key : undefined}
        disabled={busy}
        accessibilityRole="button"
        onPress={fn}
        style={{
          backgroundColor:
            style === "main"
              ? "#1957BF"
              : style === "danger"
                ? "#FFE9E7"
                : dark
                  ? "#233E69"
                  : "#E1EEFF",
          borderRadius: 14,
          padding: 12,
          minHeight: 50,
          justifyContent: "center",
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Text
          style={{
            color: style === "main" ? "white" : style === "danger" ? "#98231E" : blue,
            fontSize: 16,
            fontWeight: "bold",
            textAlign: "center",
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  function field(
    label: string,
    value: string,
    update: (s: string) => void,
    id: string,
    number = false,
  ) {
    return (
      <View style={{ gap: 4, flexGrow: 1, minWidth: 110 }}>
        <Text style={{ color: ink }}>{label}</Text>
        <TextInput
          testID={id}
          accessibilityLabel={label}
          editable={!busy}
          value={value}
          onChangeText={update}
          keyboardType={number ? "number-pad" : "default"}
          maxLength={number ? 10 : 80}
          style={{
            color: ink,
            fontSize: 17,
            padding: 10,
            minHeight: 50,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: "#8197B5",
            backgroundColor: bg,
          }}
        />
      </View>
    );
  }
  const syncError =
    error && family && note("更新できません。接続と端末の空き容量を確認してください。");
  function note(s: string) {
    return <Text style={{ color: ink, fontSize: 16 }}>{s}</Text>;
  }
  function ask(label: string, fn: () => void) {
    Alert.alert(label, "この操作を実行しますか？", [
      { text: "戻る" },
      { text: "実行", onPress: fn },
    ]);
  }
  async function save(
    id: string,
    base: number,
    value: unknown,
    resolve?: string,
    job?: string,
    review?: ReceiptReview,
  ) {
    if (lock.current) return;
    const parsed = operation.safeParse({ op: randomUUID(), id, base, value });
    if (!parsed.success) {
      Alert.alert(
        "入力を確認してください",
        "日付は YYYY-MM-DD、店名と商品は必須です。数量は1〜9999、容量は1〜999999、税込金額は0〜99999999の整数で入力してください。",
      );
      return;
    }
    const change = parsed.data;
    if (change.value.kind === "item" && !change.value.done) {
      const key = productKey(change.value.name);
      if (
        items.some(
          (r) =>
            r.id !== id &&
            r.value.kind === "item" &&
            !r.value.done &&
            productKey(r.value.name) === key,
        )
      ) {
        Alert.alert("リストにあります", "登録済みの商品の数量を変更してください");
        return;
      }
    }
    lock.current = true;
    saving(true);
    try {
      await worker.submit(false, change, resolve, undefined, job, review);
      if (change.value.kind === "purchase") {
        select(change.value.date.slice(0, 7));
        set(undefined);
        editing(undefined);
        go("ホーム");
      } else {
        itemName("");
        quantity("1");
      }
      scroll.current?.scrollTo({ y: 0 });
      void mutate();
    } catch {
      Alert.alert("保存できません", "暗号化と空き容量を確認してください");
    } finally {
      lock.current = false;
      saving(false);
    }
  }
  function submit(status: Purchase["status"]) {
    if (!draft) return;
    const { date, shop, lines } = draft;
    void save(draft.id, draft.base, {
      kind: "purchase",
      date,
      shop,
      status,
      lines: lines.map((l) => ({
        ...l,
        yen: numeric(l.yen),
        quantity: numeric(l.quantity),
        size: numeric(l.size),
      })),
    });
  }
  function changeMonth(step: number) {
    const d = new Date(`${month}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + step);
    select(d.toISOString().slice(0, 7));
  }
  function describe(v: Entry) {
    return v.kind === "purchase"
      ? v.date +
          " " +
          v.shop +
          " " +
          v.lines
            .map((l, i) => `${v.receipt?.lines[i]?.name ?? l.name} ×${l.quantity} ${money(l.yen)}`)
            .join("、") +
          " " +
          { confirmed: "確定", draft: "未確認", cancelled: "取消済み" }[v.status]
      : `${v.name} ×${v.quantity}${v.done ? " 完了" : " 未購入"}`;
  }
  function conflict(op: Operation) {
    const remote = book?.rows.find((r) => r.id === op.id);
    return (
      <View key={op.op} style={card}>
        <Text style={title}>競合 ・ 変更を確認</Text>
        {note(`端末案　${describe(op.value)}`)}
        {note(
          remote ? `共有中　${describe(remote.value)}` : "同名の商品があるか、再登録が必要です",
        )}
        {remote &&
          action("端末案で更新", () =>
            ask("共有中の内容を上書き", () => save(op.id, remote.version, op.value, op.op)),
          )}
        {action(
          "端末案を破棄",
          () =>
            ask("端末案を破棄", () =>
              worker.submit(false, undefined, op.op).catch(() => Alert.alert("保存できません")),
            ),
          "danger",
        )}
      </View>
    );
  }
  function itemForm() {
    return (
      <View style={card}>
        {field("商品名", item, itemName, "new-item")}
        {field("数量", qty, quantity, "count", true)}
        {action(
          "リストに追加",
          () =>
            save(randomUUID(), 0, {
              kind: "item",
              name: item,
              quantity: numeric(qty),
              done: false,
            }),
          "main",
        )}
      </View>
    );
  }
  const rowStyle = {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
  } as const;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }}>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <ScrollView
        ref={scroll}
        key={existing ? "receipt" : draft ? "form" : tab}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 14, padding: 16, paddingBottom: 48 }}
      >
        <View style={rowStyle}>
          <Text style={title}>
            {draft
              ? "手入力"
              : demo && tab !== "ホーム"
                ? tab === "取込"
                  ? mode === "offline"
                    ? "取込"
                    : copy.intake
                  : tab === "履歴"
                    ? "商品別価格"
                    : name
                : name}
          </Text>
          {demo && !draft && !existing
            ? tab === "ホーム" &&
              action(
                mode === "offline" ? "全件削除" : copy.reset,
                () =>
                  ask(
                    mode === "offline"
                      ? "この端末の記録・下書き・原本をすべて削除します"
                      : copy.resetConfirm,
                    async () => {
                      if (lock.current) return;
                      saving(true);
                      lock.current = true;
                      try {
                        await worker.submit(false, undefined, undefined, "resetDemo");
                        select(tokyoMonth(new Date()));
                        search("");
                        itemName("");
                        quantity("1");
                        view(undefined);
                        go("ホーム");
                        scroll.current?.scrollTo({ y: 0 });
                      } catch {
                        Alert.alert("削除できません");
                      } finally {
                        lock.current = false;
                        saving(false);
                      }
                    },
                  ),
                "danger",
              )
            : action(
                (draft || existing) && !blocked
                  ? "入力をやめる"
                  : family
                    ? "家族を切替"
                    : copy.back,
                () =>
                  existing && !blocked
                    ? editing(undefined)
                    : draft && !blocked
                      ? set(undefined)
                      : leave(),
              )}
        </View>
        {blocked ? (
          note(blocked)
        ) : (
          <>
            {note(
              family
                ? `記録先　${name} ・ ${copy.shared}`
                : mode === "offline"
                  ? "端末のみ ・ 同期なし ・ AI 無効"
                  : demo
                    ? copy.demo
                    : copy.practice,
            )}
            {!book && note(error ? "暗号化を確認できません。保存を停止しました" : "読み込み中…")}
            {book && family && (
              <View style={rowStyle}>
                <Text accessibilityLiveRegion="polite" style={{ color: ink, fontWeight: "bold" }}>
                  {book.queue.length
                    ? `未送信 ${book.queue.length}件`
                    : book.awaiting
                      ? "共有版を再取得待ち"
                      : book.conflicts.length
                        ? "競合あり"
                        : error
                          ? "接続待ち"
                          : isValidating
                            ? "同期中…"
                            : "同期済み"}
                </Text>
                {action(error ? "再試行" : "同期する", () => mutate())}
              </View>
            )}
            {/* Keep the sync status and retry at the top, without moving offer buttons under a finger. */}
            {tab !== "特売" && syncError}
            {!!incoming.version && tab !== "特売" && (
              <View style={card}>
                {note(
                  family
                    ? "新しい共有チラシがあります。家族名を確認し「特売」で開いてください。"
                    : copy.choose,
                )}
                {action("共有を取り消す", incoming.cancel)}
              </View>
            )}
            {book?.conflicts.map(conflict)}
            {existing && book ? (
              <Receipt
                splitUntil={splitUntil}
                analysisUntil={analysisUntil}
                existing={existing}
                previousNames={book.receiptNameHistory?.find((r) => r.id === existing.id)}
                family={family}
                rows={rows}
                cameraStart={false}
                manual={() => set(form())}
                top={() => scroll.current?.scrollTo({ y: 0 })}
                persist={(edit) => worker.submit(false, undefined, undefined, edit)}
                refresh={() => mutate()}
                confirm={(id, value, _job, review) =>
                  save(id, existing.version, value, undefined, undefined, review)
                }
              />
            ) : draft ? (
              <>
                <View style={card}>
                  {field(
                    "日付（YYYY-MM-DD）",
                    draft.date,
                    (date) => set({ ...draft, date }),
                    "date",
                  )}
                  {field("店名", draft.shop, (shop) => set({ ...draft, shop }), "shop")}
                </View>
                {draft.lines.map((l, i) => {
                  const patch = (value: Partial<typeof l>) =>
                    set({
                      ...draft,
                      lines: draft.lines.map((old, n) => (n === i ? { ...old, ...value } : old)),
                    });
                  return (
                    <View key={String(i)} style={card}>
                      <Text style={title}>明細 {i + 1}</Text>
                      {field("商品名", l.name, (name) => patch({ name }), `product${i}`)}
                      <View style={rowStyle}>
                        {field(
                          "数量",
                          l.quantity,
                          (quantity) => patch({ quantity }),
                          `quantity${i}`,
                          true,
                        )}
                        {field(
                          "税込価格（行合計・円）",
                          l.yen,
                          (yen) => patch({ yen }),
                          `yen${i}`,
                          true,
                        )}
                      </View>
                      {field("1点の内容量", l.size, (size) => patch({ size }), `size${i}`, true)}
                      <View style={rowStyle}>
                        {["個", "g", "ml"].map((unit) =>
                          action(
                            (unit === l.unit ? "✓ " : "") + unit,
                            () => patch({ unit }),
                            unit === l.unit ? "main" : "sub",
                          ),
                        )}
                      </View>
                      {draft.lines.length > 1 &&
                        action(
                          "明細を外す",
                          () => set({ ...draft, lines: draft.lines.filter((_, n) => n !== i) }),
                          "danger",
                        )}
                    </View>
                  );
                })}
                {draft.lines.length < 50 &&
                  action("＋ 明細を追加", () => set({ ...draft, lines: [...draft.lines, line()] }))}
                {book && action("確定して保存", () => submit("confirmed"), "main")}
                {book && action("未確認で保存", () => submit("draft"))}
              </>
            ) : (
              book && (
                <>
                  {tab === "特売" && (family || demo) && (
                    <Offers
                      flyerUntil={flyerUntil}
                      family={family ?? ""}
                      rows={rows}
                      doc={book.flyer}
                      source={book.source}
                      refresh={() => mutate()}
                      top={() => scroll.current?.scrollTo({ y: 0 })}
                      persist={(e) => worker.submit(false, undefined, undefined, e)}
                      add={(name, quantity) =>
                        save(randomUUID(), 0, { kind: "item", name, quantity, done: false })
                      }
                    />
                  )}
                  {tab === "取込" &&
                    family &&
                    !cameraStart &&
                    !book.scan &&
                    action("チラシを取り込む", () => go("特売"))}
                  {mode === "demo" &&
                    tab === "取込" &&
                    !book.scan &&
                    action(copy.flyer, () => go("特売"))}
                  {tab === "取込" && (
                    <Receipt
                      splitUntil={splitUntil}
                      analysisUntil={analysisUntil}
                      key={book.scan?.job ?? "empty"}
                      family={family}
                      rows={rows}
                      scan={book.scan}
                      batch={book.batch}
                      productNames={visibleProductNames(book, !!family)}
                      nameGeneration={book.familyNames?.generation}
                      namesPending={
                        (book.nameEdits?.edits.length ?? 0) +
                        (book.pendingProductNames?.length ?? 0)
                      }
                      namesStatus={book.nameStatus}
                      registered={(date) => {
                        select(date.slice(0, 7));
                        go("ホーム");
                        void mutate();
                      }}
                      cameraStart={cameraStart}
                      manual={() => set(form())}
                      top={() => scroll.current?.scrollTo({ y: 0 })}
                      persist={(edit) => worker.submit(false, undefined, undefined, edit)}
                      confirm={(id, value, job, review) =>
                        save(id, 0, value, undefined, job, review)
                      }
                      refresh={() => mutate()}
                    />
                  )}
                  {(tab === "ホーム" || tab === "家計簿") && (
                    <>
                      <View style={{ ...card, backgroundColor: "#1957BF" }}>
                        <Text style={{ color: "white", fontSize: 16 }}>
                          {month} の支出 ・ 確定分
                        </Text>
                        <Text style={{ color: "white", fontWeight: "bold", fontSize: 34 }}>
                          {money(monthly(rows, month))}
                        </Text>
                        <Text style={{ color: "#FFE589" }}>
                          未確認{" "}
                          {
                            purchases.filter(
                              (r) => r.value.kind === "purchase" && r.value.status === "draft",
                            ).length
                          }
                          件 ・ 取消分は除外
                        </Text>
                      </View>
                      {demo && (
                        <View style={rowStyle}>
                          {action(
                            book.scan || book.batch?.length
                              ? "未確定のレシート"
                              : mode === "offline"
                                ? "レシート取込"
                                : copy.receipt,
                            () => go("取込"),
                          )}
                          {action(copy.flyer, () => go("特売"))}
                        </View>
                      )}
                      {family && (!manualOnly || owner) && (
                        <View style={rowStyle}>
                          {action(
                            book.scan || book.batch?.length ? "未確定のレシート" : "レシートを撮る",
                            () => {
                              camera(!book.scan && !book.batch?.length);
                              go("取込");
                            },
                          )}
                          {action("チラシ", () => go("特売"))}
                          {action("画像・取込", () => {
                            camera(false);
                            go("取込");
                          })}
                        </View>
                      )}
                      {action("手入力で登録", () => set(form()), "main")}
                      <View style={rowStyle}>
                        {action("前月", () => changeMonth(-1))}
                        {action("商品別価格履歴", () => go("履歴"))}
                        {action("翌月", () => changeMonth(1))}
                      </View>
                      {!purchases.length && note("この月の購入はありません")}
                      {purchases.map(
                        ({ id, value: v, version }) =>
                          v.kind === "purchase" && (
                            <View style={card} key={id}>
                              <Text style={title}>
                                {v.shop}　{money(amount(v))}
                              </Text>
                              {mode === "demo" &&
                                note(
                                  id === seedId
                                    ? copy.sample
                                    : id === receiptId
                                      ? copy.practiceReceipt
                                      : copy.practiceManual,
                                )}
                              {note(
                                v.date +
                                  " ・ " +
                                  { confirmed: "確定", draft: "未確認", cancelled: "取消済み" }[
                                    v.status
                                  ],
                              )}
                              {v.lines.map((l, i) => (
                                <Text key={String(i)} style={{ color: ink }}>
                                  {localLabels.get(`${id}-${i}`) ?? l.name} ×{l.quantity}　
                                  {money(l.yen)}
                                </Text>
                              ))}
                              {book.originals
                                ?.filter((o) => o.id === id && o.expires > Date.now())
                                .map((o) => (
                                  <View key={o.id} style={{ gap: 10 }}>
                                    {action(
                                      detail === id ? "原本を閉じる" : "原本・初回候補を見る",
                                      () => view(detail === id ? undefined : id),
                                    )}
                                    {detail === id && (
                                      <>
                                        {note(
                                          demo
                                            ? "この端末だけに保存"
                                            : "この端末のみ ・ 家族には共有されません",
                                        )}
                                        {note(`保存期限 ${new Date(o.expires).toLocaleString()}`)}
                                        <Image
                                          accessibilityLabel="保存した原画像"
                                          source={{ uri: `data:image/jpeg;base64,${o.image}` }}
                                          resizeMode="contain"
                                          style={{ height: 330 }}
                                        />
                                        {note(
                                          o.vision
                                            ? "画像からの AI 候補（端末 OCR なし）"
                                            : "OCR 原文",
                                        )}
                                        {note(o.raw)}
                                        {o.initial && (
                                          <>
                                            {note(`初回候補 ・ ${o.initial.confidence}`)}
                                            {note(
                                              [
                                                o.initial.shop,
                                                o.initial.date,
                                                o.initial.time,
                                                `${o.initial.total ?? "不明"}円`,
                                              ].join(" "),
                                            )}
                                            {o.initial.missing?.length
                                              ? note(
                                                  "未読の数値を含むため、初回の明細金額は表示しません。",
                                                )
                                              : o.initial.lines.map((l, i) => (
                                                  <Text key={String(i)} style={{ color: ink }}>
                                                    {l.name} {l.size}
                                                    {l.unit} ×{l.quantity} {l.gross}円 値引
                                                    {l.discount}円 {l.tax}
                                                    {l.rate}%
                                                  </Text>
                                                ))}
                                          </>
                                        )}
                                        {action(
                                          "端末の原本と候補を削除",
                                          () =>
                                            ask(
                                              "購入は残して原本と候補を削除",
                                              () =>
                                                void worker
                                                  .submit(false, undefined, undefined, {
                                                    type: "erase",
                                                    id,
                                                  })
                                                  .catch(() => Alert.alert("削除できません")),
                                            ),
                                          "danger",
                                        )}
                                      </>
                                    )}
                                  </View>
                                ))}
                              {v.status !== "cancelled" && (!demo || id !== seedId) && (
                                <View style={rowStyle}>
                                  {action(
                                    "編集",
                                    () =>
                                      v.receipt
                                        ? editing({ id, value: v, version })
                                        : set(form({ id, value: v, version })),
                                    "sub",
                                    v.receipt ? "receipt-edit" : "編集",
                                  )}
                                  {action(
                                    "購入を取消",
                                    () =>
                                      ask("購入を取消", () =>
                                        save(id, version, { ...v, status: "cancelled" }),
                                      ),
                                    "danger",
                                  )}
                                </View>
                              )}
                            </View>
                          ),
                      )}
                    </>
                  )}
                  {tab === "履歴" && (
                    <>
                      {field("商品別価格履歴 ・ 全期間", filter, search, "search")}
                      {history
                        .filter((l) => l.key.includes(productKey(filter)))
                        .map((l) => (
                          <View key={l.lineId} style={card}>
                            <Text style={title}>{l.name}</Text>
                            {mode === "demo" &&
                              note(l.id === seedId ? copy.sample : copy.practiceLabel)}
                            {note(`${l.date} ・ ${l.shop}　${money(l.yen)}`)}
                            {localLabels.has(l.lineId) &&
                              note("端末の補正名 ・ 特売比較には印字名を使用")}
                            {note(
                              (l.unit === "個" ? "1" : "100") +
                                l.unit +
                                "あたり " +
                                l.price.toFixed(1) +
                                "円",
                            )}
                          </View>
                        ))}
                    </>
                  )}
                  {tab === "買い物" && (
                    <>
                      <Text style={title}>買い物リスト</Text>
                      {!demo && itemForm()}
                      {!items.length && demo && note("リストは空です。特売からも追加できます。")}
                      {items.map(
                        ({ value: v, id, version }) =>
                          v.kind === "item" && (
                            <View key={id} style={card}>
                              <Text style={title}>
                                {v.done ? (demo ? "購入済み\n" : "購入済み ・ ") : ""}
                                {v.name} ×{v.quantity}
                              </Text>
                              <View style={rowStyle}>
                                {v.quantity > 1 &&
                                  action("減らす", () =>
                                    save(id, version, { ...v, quantity: v.quantity - 1 }),
                                  )}
                                {action("増やす", () =>
                                  save(id, version, { ...v, quantity: v.quantity + 1 }),
                                )}
                                {action(v.done ? "元に戻す" : "完了", () =>
                                  save(id, version, { ...v, done: !v.done }),
                                )}
                                {mode === "demo" &&
                                  action(
                                    "リストから削除",
                                    () =>
                                      ask("この商品をリストから削除", async () => {
                                        if (lock.current) return;
                                        lock.current = true;
                                        saving(true);
                                        try {
                                          await worker.submit(false, undefined, undefined, {
                                            removeItem: id,
                                          });
                                        } catch {
                                          Alert.alert("削除できません");
                                        } finally {
                                          lock.current = false;
                                          saving(false);
                                        }
                                      }),
                                    "danger",
                                  )}
                              </View>
                            </View>
                          ),
                      )}
                      {demo && itemForm()}
                    </>
                  )}
                </>
              )
            )}
          </>
        )}
        {!blocked && tab === "特売" && syncError}
      </ScrollView>
      {!draft && !existing && !blocked && (
        <View style={{ flexDirection: "row", backgroundColor: card.backgroundColor }}>
          {tabs.map((label, index) => {
            if (manualOnly && !owner && (label === "特売" || label === "取込")) return null;
            const Icon = icons[index];
            const active = label === tab || (tab === "履歴" && label === "家計簿");
            return (
              <Pressable
                accessibilityRole="tab"
                testID={`ledger-tab-${index}`}
                key={label}
                accessibilityLabel={!demo && !family && label === "特売" ? "特売 準備中" : label}
                disabled={(!demo && !family && label === "特売") || busy}
                accessibilityState={{
                  disabled: (!demo && !family && label === "特売") || busy,
                  selected: active,
                }}
                style={{
                  opacity: !demo && !family && label === "特売" ? 0.5 : 1,
                  flex: 1,
                  minHeight: 58,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: active ? (dark ? "#233E69" : "#E1EEFF") : undefined,
                }}
                onPress={() => {
                  camera(false);
                  go(label);
                }}
              >
                <Icon size={22} color={active ? blue : ink} />
                <Text style={{ color: active ? blue : ink, fontWeight: "bold", fontSize: 12 }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </SafeAreaView>
  );
}
