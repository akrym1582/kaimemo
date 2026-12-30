import { copy } from "./copy";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  useColorScheme,
  View,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { purgeExcept, StorageUnavailable, saveRegistration } from "./database";
import { enterSession } from "./startup";
import { chooseFamily } from "./choose-family";
import * as vault from "expo-secure-store";
import { identity } from "./session";
import { manualOnly, mode, standalone, owner } from "./mode";
import { api, Denied, forget, login, requestAdmission, Reauthenticate, restore } from "./session";

type Family = {
  splitUntil?: number;
  flyerUntil?: number;
  analysisUntil?: number;
  name: string;
  id: string;
  deleting?: number;
  role: "owner" | "member";
};
type Me = { device: string; devices: { id: string }[]; families: Family[] };
type Member = { role: string; user_id: string };
const qrPrefix = "kaimemo:invite:";
export function FamilyPanel({
  close,
  open,
  initial = false,
}: {
  initial?: boolean;
  close?: () => void;
  open: (f: Family) => void;
}) {
  const dark = useColorScheme() === "dark";
  const color = dark ? "#EDF4FF" : "#132848";
  const [me, setMe] = useState<Me>();
  const [family, setFamily] = useState<Family>();
  const [members, setMembers] = useState<Member[]>([]);
  const [message, setMessage] = useState("");
  const [review, setReview] = useState<{ receipt: string; expires: number }>();
  useEffect(() => {
    if (!review) return;
    const timer = setTimeout(
      () => setReview(undefined),
      Math.max(0, review.expires * 1000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [review]);
  const manual = manualOnly && !standalone;
  const [code, setCode] = useState("");
  const [qr, setQR] = useState("");
  const [scan, setScan] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const regular = standalone || mode === "e2e";
  const [busy, setBusy] = useState(regular || owner);
  const [consenting, setConsenting] = useState(false);
  const lock = useRef(false);
  const cameraLock = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const reset = useCallback(() => {
    setConsenting(false);
    setQR("");
    setCode("");
    setReview(undefined);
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
  async function run(action: () => Promise<void>, signingIn = false) {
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
        setMessage(
          manual && signingIn
            ? "ログインできませんでした。初めての方は「参加を申請する」から始めてください。承認後は申請時と同じアカウントを選んでください。"
            : "もう一度ログインしてください",
        );
      } else if (error instanceof StorageUnavailable)
        setMessage("暗号化を確認できません。端末への保存を停止しました。");
      else setMessage("操作できません。接続と権限を確認し、再接続してください。");
    } finally {
      lock.current = false;
      setBusy(false);
      scroll.current?.scrollTo({ y: 0 });
    }
  }
  function button(
    label: string,
    action: () => Promise<void>,
    key = label,
    role?: "login" | "restore",
  ) {
    const danger = /削除|除名|退出|失効/.test(label);
    const secondary =
      /戻る|一覧/.test(label) || (manual && (role === "restore" || (role === "login" && !review)));
    return (
      <Pressable
        key={key}
        disabled={busy}
        accessibilityRole="button"
        onPress={() => run(action, role === "login")}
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
  async function reload(resume = false) {
    reset();
    const next: Me = await api("/me");
    await purgeExcept(next.families.filter((f) => !f.deleting).map((f) => f.id));
    setMe(next);
    if ((standalone || owner) && resume) {
      const last = await vault.getItemAsync("last.family");
      const account = identity();
      const choice = chooseFamily(
        next.families,
        last?.startsWith(`${account}.`) ? last.slice(account.length + 1) : null,
      );
      if (choice) {
        await select(choice);
        await enter(choice);
      }
    }
  }
  async function enter(f: Family) {
    if (standalone || owner) {
      await vault.setItemAsync("last.family", `${identity()}.${f.id}`);
      if (AppState.currentState !== "active") return;
    }
    open(f);
  }
  const [startup] = useState(() => async () => {
    if (!regular && !owner) return;
    await run(async () => {
      const status = await enterSession();
      if (status === "expired") throw new Reauthenticate();
      if (status === "storage") throw new StorageUnavailable();
      if (status === "unavailable") {
        setMessage(
          "端末を確認できません。接続後に再接続してください。未送信の記録は端末に残ります。",
        );
        return;
      }
      if (status === "ready") await reload(initial);
    });
  });
  useEffect(() => {
    void startup();
  }, [startup]);

  async function signOut() {
    let confirmed = false;
    try {
      await api("/logout", "POST");
      confirmed = true;
    } catch {
      // A missing key or a network error cannot confirm server revocation.
    }
    reset();
    try {
      await forget();
      if (standalone || owner) await vault.deleteItemAsync("last.family");
    } finally {
      await purgeExcept();
    }
    setMessage(
      confirmed
        ? "ログアウトしました"
        : "端末からログアウトしました。サーバー側の終了は未確認です。別の端末から失効してください。",
    );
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
      await reviewInvitation(token);
    });
  }
  async function reviewInvitation(token: string) {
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
  }
  const root = `/families/${family?.id}`;
  const hint = { color, fontSize: 16 };
  const title = { color, fontSize: 22, fontWeight: "bold" } as const;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: dark ? "#0D1D33" : "#F5F8FE" }}>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Text accessibilityRole="header" style={title}>
          {manual && !owner ? "かいメモ ・ 手入力" : "家族と端末"}
        </Text>
        {!owner && mode !== "regular" && (
          <Text style={{ color }}>{mode === "preview" ? copy.pilot : copy.local}</Text>
        )}
        {busy ? (
          <Text style={{ color }}>確認中…</Text>
        ) : message ? (
          <Text accessibilityLiveRegion="polite" style={{ color }}>
            {message}
          </Text>
        ) : null}
        {!me ? (
          <>
            {manual &&
              (review ? (
                <View style={{ gap: 10 }}>
                  <Text accessibilityRole="header" style={title}>
                    参加申請・承認待ち
                  </Text>
                  <Text style={{ color }}>
                    管理者にこの画面を見せ、照合番号をすべて確認してください。
                  </Text>
                  <Text
                    style={{
                      color,
                      fontFamily: "monospace",
                      fontSize: 18,
                      backgroundColor: dark ? "#18345A" : "#E1EEFF",
                      padding: 12,
                      borderRadius: 10,
                    }}
                  >
                    {review.receipt.match(/.{4}/g)?.join(" ")}
                  </Text>
                  <Text style={{ color }}>
                    照合期限 {new Date(review.expires * 1000).toLocaleTimeString("ja-JP")}
                  </Text>
                  <Text style={hint}>
                    承認されたら、申請時と同じアカウントでログインしてください。
                  </Text>
                </View>
              ) : (
                <>
                  <Text accessibilityRole="header" style={title}>
                    初めての方
                  </Text>
                  <Text style={hint}>
                    管理者の受付中に申請してください。本人確認のためアカウントの識別子を照合し、申請情報を一時保管します。
                  </Text>
                  {button("参加を申請する", async () => {
                    try {
                      const pending = await requestAdmission();
                      if (AppState.currentState === "active") setReview(pending);
                    } catch {
                      setMessage("申請できません。管理者に受付状況を確認してください。");
                    }
                  })}
                </>
              ))}
            {manual && !review && (
              <Text style={hint}>承認済みの方は、申請時と同じアカウントを選んでください。</Text>
            )}
            {regular ? (
              consenting ? (
                <>
                  <Text accessibilityRole="header" style={title}>
                    アカウントの利用
                  </Text>
                  <Text style={hint}>
                    Google
                    の識別子を照合し、初回はアカウントと端末を登録します。次回からこの端末で自動ログインします。既存の家族への参加には招待が必要です。
                  </Text>
                  {button(
                    "同意して続ける",
                    async () => {
                      setConsenting(false);
                      await login("register-v1");
                      await reload(initial);
                    },
                    undefined,
                    "login",
                  )}
                  {button("同意せず戻る", async () => setConsenting(false))}
                </>
              ) : (
                button(copy.account, async () => setConsenting(true))
              )
            ) : (
              button(
                mode === "manual" && !owner ? copy.test : "Google でログイン",
                async () => {
                  setReview(undefined);
                  await login();
                  await reload(owner && initial);
                },
                undefined,
                "login",
              )
            )}
            {manual && !review && <Text style={hint}>この端末でログイン済みの方</Text>}
            {!consenting &&
              button(
                "保存した端末で再接続",
                async () => {
                  setReview(undefined);
                  await restore();
                  await reload(initial);
                },
                undefined,
                "restore",
              )}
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
            {manualOnly ? (
              <>
                <Text style={{ color }}>招待された方は管理者の招待コードを入力してください。</Text>
                <TextInput
                  testID="invitation-code"
                  accessibilityLabel="招待コード"
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={80}
                  value={code}
                  onChangeText={setCode}
                  style={{
                    color,
                    borderWidth: 1,
                    borderColor: color,
                    borderRadius: 12,
                    minHeight: 50,
                    padding: 10,
                  }}
                />
                {!!code &&
                  button("参加先を確認", async () => {
                    const token = code.trim().replace(/^kaimemo:invite:/, "");
                    setCode("");
                    if (!/^[\w-]{43}$/.test(token)) throw Error();
                    await reviewInvitation(token);
                  })}
              </>
            ) : (
              button("招待 QR を読み取る", async () => {
                if (!permission?.granted && !(await requestPermission()).granted) throw Error();
                cameraLock.current = false;
                setScan(true);
              })
            )}
            {scan && (
              <CameraView
                style={{ height: 250 }}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={({ data }) => inspect(data)}
              />
            )}
            <Text style={title}>ログイン端末</Text>
            {(regular || owner) &&
              button("ログアウト", async () => {
                Alert.alert(
                  "ログアウトしますか？",
                  "この端末の家族の記録と未送信の変更を消去します。共有済みの記録は残ります。",
                  [
                    { text: "取消", style: "cancel" },
                    {
                      text: "消去してログアウト",
                      style: "destructive",
                      onPress: () => run(signOut),
                    },
                  ],
                );
              })}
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
            {button("家族の家計簿を開く", () => enter(family))}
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
                    {manualOnly && (
                      <Text style={{ color: "#132848", fontFamily: "monospace" }}>{qr}</Text>
                    )}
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
        {close &&
          button("家計簿へ戻る", async () => {
            reset();
            close();
          })}
      </ScrollView>
    </SafeAreaView>
  );
}
