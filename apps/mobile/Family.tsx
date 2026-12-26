import { mode } from "./mode";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useCallback, useState, useRef, useEffect } from "react";
import {
  StatusBar,
  Alert,
  AppState,
  Pressable,
  ScrollView,
  Text,
  View,
  useColorScheme,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { saveRegistration, StorageUnavailable, purgeExcept } from "./database";
import { api, login, restore, Denied, Reauthenticate, forget } from "./session";

type Family = { name: string; id: string; deleting?: number; role: "owner" | "member" };
type Me = { device: string; devices: { id: string }[]; families: Family[] };
type Member = { role: string; user_id: string };
const qrPrefix = "kaimemo:invite:";
export function FamilyPanel({ close, open }: { close: () => void; open: (f: Family) => void }) {
  const dark = useColorScheme() === "dark";
  const color = dark ? "#EDF4FF" : "#132848";
  const [me, setMe] = useState<Me>();
  const [family, setFamily] = useState<Family>();
  const [members, setMembers] = useState<Member[]>([]);
  const [message, setMessage] = useState("");
  const [qr, setQR] = useState("");
  const [scan, setScan] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const cameraLock = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const reset = useCallback(() => {
    setQR("");
    setScan(false);
    setMembers([]);
    setFamily(undefined);
    setMe(undefined);
  }, []);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        reset();
        setMessage("");
      }
    });
    return () => subscription.remove();
  }, [reset]);
  useEffect(() => {
    if (!qr) return;
    const timer = setTimeout(() => setQR(""), 590000);
    return () => clearTimeout(timer);
  }, [qr]);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setQR("");
    setMessage("");
    try {
      await action();
      if (AppState.currentState !== "active") reset();
    } catch (error) {
      reset();
      if (error instanceof Reauthenticate) await forget().catch(() => undefined);
      try {
        if (error instanceof Reauthenticate) await purgeExcept();
      } catch {
        setMessage("端末データの消去を再試行してください");
        return;
      }
      if (error instanceof Reauthenticate) {
        setMessage("もう一度ログインしてください");
      } else if (error instanceof StorageUnavailable)
        setMessage("暗号化を確認できません。端末への保存を停止しました。");
      else setMessage("操作できません。接続と権限を確認し、再接続してください。");
    } finally {
      lock.current = false;
      setBusy(false);
      scroll.current?.scrollTo({ y: 0 });
    }
  }
  function button(label: string, action: () => Promise<void>, key = label) {
    const danger = /削除|除名|退出|失効/.test(label);
    const secondary = /戻る|一覧/.test(label);
    return (
      <Pressable
        key={key}
        disabled={busy}
        accessibilityRole="button"
        onPress={() => run(action)}
        style={{
          backgroundColor: danger ? "#FFE9E7" : secondary ? "#E1EEFF" : "#1957BF",
          alignSelf: danger ? "flex-start" : "stretch",
          minHeight: 52,
          padding: 13,
          borderRadius: 15,
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            color: danger ? "#9B231C" : secondary ? "#1957BF" : "white",
            textAlign: "center",
            fontWeight: "bold",
            fontSize: 16,
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  function confirm(label: string, action: () => Promise<void>) {
    Alert.alert(label, "この操作を実行しますか？", [
      { text: "取消", style: "cancel" },
      { text: "実行", onPress: () => run(action) },
    ]);
  }
  async function reload() {
    reset();
    const next: Me = await api("/me");
    await purgeExcept(next.families.filter((f) => !f.deleting).map((f) => f.id));
    setMe(next);
  }
  async function select(f: Family) {
    try {
      const root = `/families/${f.id}`;
      let { label } = await api(`${root}/registration`);
      if (label === null && f.role === "owner") {
        await api(`${root}/registration`, "PUT", { label: f.name });
        label = (await api(`${root}/registration`)).label;
      }
      if (!label) throw Error("Registration pending");
      await saveRegistration(f.id, label);
      setMembers(await api(`${root}/members`));
      setFamily(f);
      setMessage("暗号化して再読込済み");
    } catch (e) {
      if (e instanceof Denied) await purgeExcept([], f.id);
      throw e;
    }
  }
  async function create() {
    const name = me?.families.length ? `わが家 ${me.families.length + 1}` : "わが家";
    const { id } = await api("/families", "POST", { name });

    await reload();
    await select({ id, name, role: "owner" });
  }
  async function inspect(data: string) {
    if (cameraLock.current) return;
    cameraLock.current = true;
    setScan(false);
    await run(async () => {
      if (!data.startsWith(qrPrefix)) throw Error();
      const token = data.slice(qrPrefix.length);
      const { name } = await api("/inspect", "POST", { token });
      Alert.alert("家族に参加", name, [
        { text: "取消", style: "cancel" },
        {
          text: "参加する",
          onPress: () =>
            run(async () => {
              await api("/accept", "POST", { token });
              await reload();
            }),
        },
      ]);
    });
  }
  const root = `/families/${family?.id}`;
  const title = { color, fontSize: 22, fontWeight: "bold" } as const;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: dark ? "#0D1D33" : "#F5F8FE" }}>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Text accessibilityRole="header" style={title}>
          家族と端末
        </Text>
        <Text style={{ color }}>ローカル試験用・合成データ限定</Text>
        {busy ? (
          <Text style={{ color }}>確認中…</Text>
        ) : message ? (
          <Text accessibilityLiveRegion="polite" style={{ color }}>
            {message}
          </Text>
        ) : null}
        {!me ? (
          <>
            {button(mode === "e2e" ? "架空アカウントでログイン" : "Google でログイン", async () => {
              await login();
              await reload();
            })}
            {button("保存した端末で再接続", async () => {
              await restore();
              await reload();
            })}
          </>
        ) : !family ? (
          <>
            <Text style={{ color }}>端末の署名を確認しました</Text>
            {me.families.map((f) =>
              f.deleting
                ? button(
                    `${f.name}の削除を再開`,
                    async () => {
                      await api(`/families/${f.id}/remove`, "DELETE");
                      await reload();
                    },
                    f.id,
                  )
                : button(`${f.name}を開く`, () => select(f), f.id),
            )}
            {button("家族を作成", create)}
            {button("招待 QR を読み取る", async () => {
              if (!permission?.granted && !(await requestPermission()).granted) throw Error();
              cameraLock.current = false;
              setScan(true);
            })}
            {scan && (
              <CameraView
                style={{ height: 250 }}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => inspect(data)}
              />
            )}
            <Text style={title}>ログイン端末</Text>
            {me.devices.map((d) =>
              d.id === me.device ? (
                <Text key={d.id} style={{ color }}>
                  この端末 ・ {d.id.slice(0, 8)}
                </Text>
              ) : (
                button(
                  `${d.id.slice(0, 8)} を失効`,
                  async () =>
                    confirm("端末を失効", async () => {
                      await api(`/devices/${d.id}`, "DELETE");
                      await reload();
                    }),
                  d.id,
                )
              ),
            )}
          </>
        ) : (
          <>
            <Text style={title}>{family.name}</Text>
            <Text style={{ color }}>
              {family.role === "owner" ? "管理者" : "メンバー"} ・ {members.length}人
            </Text>
            {button("家族の家計簿を開く", async () => open(family))}
            {button("家族一覧へ", reload)}
            {family.role === "owner" ? (
              <>
                {button("招待 QR を表示", async () => {
                  setQR((await api(`${root}/invite`, "POST")).token);
                })}
                {qr ? (
                  <View
                    style={{ alignItems: "center", padding: 16, backgroundColor: "white", gap: 8 }}
                  >
                    <QRCode value={qrPrefix + qr} size={180} />
                    <Text style={{ color: "#132848" }}>10分以内・1回限り</Text>
                  </View>
                ) : null}
                {members
                  .filter((m) => m.role === "member")
                  .map((m) =>
                    button(
                      `${m.user_id.slice(0, 8)} を除名`,
                      async () =>
                        confirm("家族から除名", async () => {
                          await api(`${root}/members/${m.user_id}`, "DELETE");
                          await select(family);
                        }),
                      m.user_id,
                    ),
                  )}
                {button("家族を削除", async () =>
                  confirm("家族を削除", async () => {
                    await api(`${root}/remove`, "DELETE");
                    await reload();
                  }),
                )}
              </>
            ) : (
              button("家族を退出", async () =>
                confirm("家族を退出", async () => {
                  await api(`${root}/leave`, "POST");
                  await reload();
                }),
              )
            )}
          </>
        )}
        {button("家計簿へ戻る", async () => {
          reset();
          close();
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
