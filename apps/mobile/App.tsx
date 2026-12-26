import { requireNativeModule } from "expo";
import { Ledger } from "./Ledger";
import { mode } from "./mode";
import { FamilyPanel } from "./Family";
import { historySchema, type History } from "@kaimemo/contracts";
import { per100g } from "@kaimemo/domain";
import * as SecureStore from "expo-secure-store";
import { atom, useAtom } from "jotai";
import { tabs, icons } from "./tabs";
import { Camera, FileText } from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  AppState,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import useSWR from "swr";

const demo = mode === "demo";
const tabAtom = atom(0);
const milkKey = "sample.milk";
async function history(): Promise<History> {
  if (demo)
    return [400, 350].map((grams, index) => {
      const yen = index === 0 ? 158 : 148;
      return { name: "プレーンヨーグルト", grams, yen, per100g: per100g(yen, grams) };
    });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch("https://127.0.0.1:8787/history", { signal: controller.signal });
    if (!response.ok) throw Error("history unavailable");
    return historySchema.parse(await response.json());
  } finally {
    clearTimeout(timeout);
  }
}
const receiver = requireNativeModule<{ hasShare(): boolean; clearShare(): boolean }>(
  "KaimemoDevice",
);
function Main() {
  const [shared, setShared] = useState(() => !demo && receiver.hasShare());
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") setShared(!demo && receiver.hasShare());
    });
    return () => listener.remove();
  }, []);
  const dark = useColorScheme() === "dark";
  const color = dark ? "#EDF4FF" : "#132848";
  const blue = dark ? "#A2CAFF" : "#1957BF";
  const tint = dark ? "#233E69" : "#E1EEFF";
  const card = { backgroundColor: dark ? "#172C4B" : "white" };
  const [tab, setTab] = useAtom(tabAtom);
  const { data, error, mutate, isValidating } = useSWR(["sample", demo], history, {
    shouldRetryOnError: false,
  });
  const milk = useSWR(milkKey, async () => (await SecureStore.getItemAsync(milkKey)) === "1", {
    shouldRetryOnError: false,
  });
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  async function toggle() {
    setSaving(true);
    try {
      if (milk.data) await SecureStore.deleteItemAsync(milkKey);
      else await SecureStore.setItemAsync(milkKey, "1");
      await milk.mutate();
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  const title = [styles.title, { color }];
  const [familyOpen, setFamilyOpen] = useState(false);
  const [book, setBook] = useState<{ id: string | null; name: string; edit?: boolean }>();
  if (book)
    return (
      <Ledger
        family={book.id}
        name={book.name}
        start={!!book.edit}
        close={() => setBook(undefined)}
      />
    );
  if (familyOpen) return <FamilyPanel open={setBook} close={() => setFamilyOpen(false)} />;
  const manual = () => setBook({ id: null, name: "練習用の家計簿", edit: true });
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: dark ? "#0D1D33" : "#F5F8FE" }}>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <ScrollView key={tab} contentContainerStyle={styles.content}>
        <View style={styles.row}>
          <Text style={{ fontSize: 26, fontWeight: "bold", color: blue }}>kaimemo</Text>
          <Text style={{ color: blue, backgroundColor: tint, borderRadius: 14, padding: 8 }}>
            {demo ? "デモ・同期なし" : "ローカル試験・同期なし"}
          </Text>
        </View>
        {shared && receiver.hasShare() && (
          <View style={[styles.panel, card]}>
            <Text style={{ color }}>
              共有チラシが届きました。家族を選び、家計簿の「特売」で開いてください。まだ送信していません。
            </Text>
            <Pressable
              style={[styles.button, { backgroundColor: tint }]}
              onPress={() => {
                receiver.clearShare();
                setShared(false);
              }}
            >
              <Text style={{ color: blue }}>共有を取り消す</Text>
            </Pressable>
          </View>
        )}
        {tab === 1 && !demo && (
          <Pressable
            accessibilityRole="button"
            style={styles.button}
            onPress={() => setFamilyOpen(true)}
          >
            <Text style={styles.white}>家族と端末</Text>
          </Pressable>
        )}
        {tab === 0 && (
          <>
            <View style={[styles.panel, styles.primary]}>
              <Text style={styles.white}>今月の支出（架空）</Text>
              <View style={styles.row}>
                <Text style={[styles.white, { fontSize: 40 }]}>
                  {data && !error
                    ? `${data.reduce((sum, row) => sum + row.yen, 0).toLocaleString("ja-JP")} 円`
                    : "—"}
                </Text>
                <Text accessible={false} style={{ fontSize: 46 }}>
                  🧺
                </Text>
              </View>
              <Text style={{ color: "#FFE589" }}>
                {data && !error ? `${data.length}件の購入履歴` : "金額未取得"}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              style={styles.button}
              onPress={demo ? manual : () => setFamilyOpen(true)}
            >
              <Text style={styles.white}>{demo ? "手入力で登録" : "家族を選ぶ・再接続"}</Text>
            </Pressable>
            {!demo && (
              <Pressable
                accessibilityRole="button"
                style={[styles.button, { backgroundColor: tint }]}
                onPress={manual}
              >
                <Text style={{ color: blue, fontWeight: "bold" }}>手入力練習・共有なし</Text>
              </Pressable>
            )}
            <View style={styles.row}>
              {["レシートを撮る", "チラシを取り込む"].map((label, i) => {
                const Icon = i === 0 ? Camera : FileText;
                return (
                  <Pressable
                    key={label}
                    disabled={demo}
                    accessibilityRole="button"
                    onPress={() => setFamilyOpen(true)}
                    style={[styles.action, i === 0 ? { backgroundColor: tint } : card]}
                  >
                    <Icon color={blue} />
                    <Text style={{ color: blue, fontWeight: "bold", textAlign: "center" }}>
                      {label}
                    </Text>
                    <Text style={{ color }}>{!demo ? "家族を選択" : "準備中"}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
        {tab !== 4 ? (
          <>
            <Text accessibilityRole="header" style={title}>
              購入履歴
            </Text>
            {error ? (
              <View style={[styles.panel, card]}>
                <Text style={{ color }}>購入履歴を取得できません。接続を確認してください。</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.button}
                  onPress={() => mutate()}
                >
                  <Text style={styles.white}>{isValidating ? "再接続中…" : "再試行"}</Text>
                </Pressable>
              </View>
            ) : !data ? (
              <Text style={{ color }}>読み込み中…</Text>
            ) : data.length === 0 ? (
              <Text style={{ color }}>購入履歴はありません</Text>
            ) : (
              data.map((row, index) => (
                <View key={String(index)} style={[styles.panel, styles.row, card]}>
                  <Text accessible={false} style={{ fontSize: 30 }}>
                    🥣
                  </Text>
                  <View style={{ flexGrow: 1, flexShrink: 1 }}>
                    <Text style={{ color, fontWeight: "bold" }}>{row.name}</Text>
                    <Text style={{ color }}>
                      {row.grams === null ? "容量不明" : `${row.grams}g`} ・ 税込{row.yen}円
                    </Text>
                  </View>
                  <Text style={{ color: blue, fontWeight: "bold" }}>
                    {row.per100g === null ? "比較なし" : `100gあたり${row.per100g.toFixed(1)}円`}
                  </Text>
                </View>
              ))
            )}
            <Pressable
              accessibilityRole="button"
              style={[styles.button, { backgroundColor: tint }]}
              onPress={() => setBook({ id: null, name: "練習用の家計簿" })}
            >
              <Text style={{ color: blue, fontWeight: "bold" }}>練習の記録を見る（共有なし）</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.button} onPress={() => setTab(4)}>
              <Text style={styles.white}>買い物リストを開く</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={title}>
              買い物リスト
            </Text>
            <Text style={{ color }}>この端末だけに保存します</Text>
            {milk.error ? (
              <Pressable
                style={styles.button}
                accessibilityRole="button"
                onPress={() => milk.mutate()}
              >
                <Text style={styles.white}>読み込み失敗 ・ 再試行</Text>
              </Pressable>
            ) : milk.isLoading ? (
              <Text style={{ color }}>読み込み中…</Text>
            ) : (
              <>
                <View style={[styles.panel, card]}>
                  <Text style={title}>{milk.data ? "🥛 牛乳 1L" : "買うものはありません"}</Text>
                </View>
                {failed && (
                  <Text accessibilityRole="alert" style={{ color }}>
                    保存できません。もう一度お試しください。
                  </Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  style={styles.button}
                  onPress={toggle}
                >
                  <Text style={styles.white}>
                    {saving ? "保存中…" : milk.data ? "牛乳を削除" : "牛乳を追加"}
                  </Text>
                </Pressable>
              </>
            )}
          </>
        )}
        <Text style={{ color }}>
          {demo
            ? "架空の例です。画像取込と特売は準備中です"
            : "架空の例です。画像は家族の「取込」から選べます。"}
        </Text>
      </ScrollView>
      <View style={[{ flexDirection: "row" }, card]}>
        {tabs.map((label, i) => {
          const Icon = icons[i];
          const disabled = demo && i === 3;
          const ink = tab === i ? blue : color;
          return (
            <Pressable
              key={label}
              accessibilityRole="tab"
              accessibilityLabel={label + (disabled ? " 準備中" : "")}
              accessibilityState={{ selected: tab === i, disabled }}
              disabled={disabled}
              style={[
                styles.tab,
                tab === i && { backgroundColor: tint },
                disabled && { opacity: 0.55 },
              ]}
              onPress={() =>
                i === 2 || i === 3 ? (demo ? manual() : setFamilyOpen(true)) : setTab(i)
              }
            >
              <Icon color={ink} size={22} />
              <Text
                style={{
                  color: ink,
                  fontSize: 12,
                  textAlign: "center",
                  fontWeight: tab === i ? "bold" : "normal",
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}
const styles = StyleSheet.create({
  content: { gap: 14, padding: 16, paddingBottom: 32 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 10,
  },
  panel: { borderRadius: 20, padding: 16, gap: 10 },
  primary: { backgroundColor: "#1957BF" },
  title: { fontWeight: "bold", fontSize: 19 },
  white: { color: "white", fontSize: 16, fontWeight: "bold" },
  action: { flex: 1, minWidth: 122, borderRadius: 18, padding: 12, alignItems: "center", gap: 5 },
  button: {
    minHeight: 54,
    borderRadius: 16,
    backgroundColor: "#1957BF",
    alignItems: "center",
    justifyContent: "center",
    padding: 10,
  },
  tab: { flex: 1, minHeight: 64, alignItems: "center", paddingVertical: 10, gap: 4 },
});
