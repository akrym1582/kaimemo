import { useState, useRef, useEffect } from "react";
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from "react-native";
import { requireNativeModule } from "expo";
import * as Crypto from "expo-crypto";
import { type Region, type Scan, checkedRegions, detection } from "@kaimemo/contracts";
import { imageId } from "@kaimemo/domain";
import { Photo } from "./Photo";
import { api, Denied, Reauthenticate } from "./session";
import type { BatchEdit } from "./batch";
import { mode } from "./mode";

const device = requireNativeModule<{
  receiptRegion(
    png: string,
    box: number[],
    vision: boolean,
  ): Promise<{ raw: string; image: string }>;
}>("KaimemoDevice");
type Sheet = { png: string; width: number; height: number };
export function Regions({
  scan,
  family,
  until,
  available,
  local,
  persist,
  discard,
  back,
  top,
  refresh,
}: {
  scan: Scan;
  family: string | null;
  until: number;
  available: number;
  local: boolean;
  persist: (edit: BatchEdit) => Promise<void>;
  discard: () => Promise<void>;
  back?: () => void;
  top: () => void;
  refresh: () => void;
}) {
  const [sheet, setSheet] = useState<Sheet>();
  const [boxes, setBoxes] = useState<Region[]>([]);
  const [expected, count] = useState<number>();
  const [message, notify] = useState("");
  const [working, status] = useState("");
  const [drawing, draw] = useState<number>();
  const [drag, move] = useState<Region>();
  const start = useRef([0, 0]);
  const alive = useRef(true),
    lock = useRef(false);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const { width, height } = useWindowDimensions();
  const clock = () => Date.now() + 30000 < Math.min(until, scan.expires);
  const enabled = !local && !!family && clock() && scan.split === "pending";
  function label(s: string) {
    return (
      <Text style={{ fontSize: 16, color: "#132848", backgroundColor: "#E1EEFF", padding: 10 }}>
        {s}
      </Text>
    );
  }
  function btn(s: string, fn: () => void, primary = false) {
    return (
      <Pressable
        accessibilityRole="button"
        disabled={!!working}
        onPress={fn}
        style={{
          minHeight: 48,
          padding: 12,
          justifyContent: "center",
          borderRadius: 12,
          backgroundColor: primary ? "#1957BF" : "#E1EEFF",
        }}
      >
        <Text
          style={{
            textAlign: "center",
            fontSize: 16,
            fontWeight: "bold",
            color: primary ? "white" : "#132848",
          }}
        >
          {s}
        </Text>
      </Pressable>
    );
  }
  async function run(title: string, action: () => Promise<void>) {
    if (lock.current || !alive.current) return;
    lock.current = true;
    status(title);
    notify("");
    try {
      await action();
    } catch (e) {
      if (e instanceof Denied || e instanceof Reauthenticate) refresh();
      if (alive.current)
        notify(
          title === "枠を検出中…"
            ? "検出結果を確認できません。料金が発生した可能性があります。再送せず手動で囲んでください。"
            : "重複、期限、枠の大きさ、空き容量を確認してください。分割は保存されていません。",
        );
    } finally {
      lock.current = false;
      if (alive.current) {
        status("");
        top();
      }
    }
  }
  const info = label(
    working || message || "写真と枚数を照合してください。見落としや重なりは手で修正できます。",
  );
  const cancel = (
    <>
      {back && btn("一覧に戻る", back)}
      {btn("分割を取り消して画像を削除", () =>
        Alert.alert("元の下書きを削除しますか？", "すでに送信した処理は取り消せません。", [
          { text: "戻る" },
          { text: "削除", onPress: () => run("削除中…", discard) },
        ]),
      )}
    </>
  );
  if (!sheet)
    return (
      <>
        {label("1枚の写真に複数のレシート")}
        {info}
        {label(
          enabled
            ? "送信前に、氏名・番号・周囲の写り込みを隠してください。"
            : "AI 分割は利用できません。端末だけで枠を作れます。",
        )}
        <Photo
          splitting
          original={scan.image}
          offline={!enabled}
          busy={!!working}
          accept={(png) =>
            run("画像を準備中…", async () => {
              const { width, height } = await Image.getSize("data:image/png;base64," + png);
              setSheet({ png, width, height });
            })
          }
        />
        {cancel}
      </>
    );
  const uri = "data:image/png;base64," + sheet.png;
  const w = Math.floor(
    Math.min(width - 46, (Math.max(140, height - 240) * sheet.width) / sheet.height),
  );
  const h = (w * sheet.height) / sheet.width;
  const data = { count: boxes.length, uncertain: false, boxes };
  const canFit = boxes.length <= available;
  let valid = true;
  try {
    checkedRegions(data, sheet.width, sheet.height);
  } catch {
    valid = false;
  }
  function point(e: GestureResponderEvent) {
    return [e.nativeEvent.locationX / w, e.nativeEvent.locationY / h].map((n) =>
      Math.round(1000 * Math.max(0, Math.min(1, n))),
    );
  }
  function area(e: GestureResponderEvent) {
    const [x, y] = point(e),
      [a, b] = start.current;
    return {
      left: Math.min(x, a),
      top: Math.min(y, b),
      right: Math.max(x, a),
      bottom: Math.max(y, b),
    };
  }
  function canvas(editing: boolean) {
    const list = boxes.filter((_, i) => !editing || i !== drawing);
    if (editing && drag) list.push(drag);
    return (
      <View
        style={{ width: w, height: h, alignSelf: "center" }}
        accessible
        accessibilityLabel={editing ? "範囲を指で囲む" : "分割する写真"}
        onStartShouldSetResponder={() => editing}
        onResponderGrant={(e) => {
          start.current = point(e);
        }}
        onResponderMove={(e) => move(area(e))}
        onResponderTerminate={() => move(undefined)}
        onResponderRelease={(e) => {
          if (drawing === undefined || !sheet) return;
          const box = area(e);
          move(undefined);
          try {
            checkedRegions({ count: 1, uncertain: false, boxes: [box] }, sheet.width, sheet.height);
          } catch {
            return;
          }
          const next = boxes.slice();
          next[drawing] = box;
          setBoxes(next);
          draw(undefined);
          notify("");
          top();
        }}
      >
        <View pointerEvents="none">
          <Image source={{ uri }} style={{ width: w, height: h }} />
        </View>
        {list.map((b, i) => (
          <View
            pointerEvents="none"
            key={JSON.stringify(b)}
            style={{
              position: "absolute",
              left: (w * b.left) / 1000,
              top: (h * b.top) / 1000,
              width: (w * (b.right - b.left)) / 1000,
              height: (h * (b.bottom - b.top)) / 1000,
              borderWidth: 2,
              borderColor: "#1957BF",
            }}
          >
            <Text
              style={{
                alignSelf: "flex-start",
                backgroundColor: "#1957BF",
                color: "white",
                padding: 3,
              }}
            >
              {i + 1}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  function discover() {
    if (!enabled || !family || !sheet) return;
    Alert.alert(
      "枠の検出に画像を送信しますか？",
      "表示した加工済み画像全体を1回送ります。読み取り・登録は別途確認します。",
      [
        { text: "戻る" },
        {
          text: "画像を送信して枠を検出",
          onPress: () =>
            run("枠を検出中…", async () => {
              if (!clock()) throw Error();
              const job = Crypto.randomUUID();
              await persist({ type: "attempt", job: scan.job });
              if (!alive.current || !clock()) return;
              const r = await api("/families/" + family + "/luna", "POST", {
                job,
                mode: "image",
                consent: "receipt-regions-v1",
                mime: "image/png",
                image: sheet.png,
              });
              if (!alive.current) return;
              if (r.job !== job || !clock()) throw Error();
              const result = detection.parse(r.candidate);
              checkedRegions(result, sheet.width, sheet.height);
              count(result.count);
              setBoxes(result.boxes);
              notify(
                !result.count
                  ? "枠が見つかりません。手で追加してください。"
                  : result.uncertain
                    ? "検出が不確かです。枠と枚数を修正してください。"
                    : "AI の候補です。写真と枚数・四辺を照合してください。",
              );
            }),
        },
      ],
    );
  }
  function confirm(deviceOnly: boolean) {
    if (!sheet) return;
    Alert.alert(
      boxes.length + "枚すべての範囲を確認しましたか？",
      "元の下書きをこの枠の画像に置き換えます。ここでは送信・購入登録しません。",
      [
        { text: "戻る" },
        {
          text: "個別の下書きを作る",
          onPress: () =>
            run("端末で切り出し中…", async () => {
              const parts = checkedRegions(data, sheet.width, sheet.height);
              const children: Scan[] = [];
              for (const [i, rect] of parts.entries()) {
                if (!alive.current) return;
                status(i + 1 + " / " + parts.length + " 枚目を準備中…");
                const vision = !deviceOnly && !!scan.vision;
                const { image, raw } = await device.receiptRegion(sheet.png, rect, vision);
                const id = imageId(
                  await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, image),
                );
                children.push({
                  id,
                  job: Crypto.randomUUID(),
                  expires: scan.expires,
                  image,
                  raw,
                  vision,
                  deviceOnly,
                  part: true,
                });
              }
              if (!alive.current) return;
              await persist({ type: "divide", job: scan.job, children });
              back?.();
            }),
        },
      ],
    );
  }
  return (
    <>
      {label(
        "分割範囲 ・ " +
          boxes.length +
          "枚" +
          (expected === undefined ? "" : "（AI 候補 " + expected + "枚）"),
      )}
      {info}
      {canvas(false)}
      {!boxes.length && enabled && (
        <>
          {label(
            (mode === "e2e"
              ? "合成試験 ・ ローカル模擬解析。"
              : "Cloudflare 経由で Azure GPT-6 Luna に送信。一時保持の可能性があります。") +
              "氏名・会員番号などが残っていないか確認してください。検出1回と、その後の個別解析は各1回分の料金。1回の最大予約は約0.281米ドルです。",
          )}
          {btn("AIでレシートを分割", discover, true)}
        </>
      )}
      {!enabled &&
        !boxes.length &&
        label(
          scan.split === "attempted"
            ? "検出の送信手続き済み。再送はできません。枠を手で追加してください。"
            : "AI 分割は利用停止中です。",
        )}
      {boxes.length < 10 && btn("手動で枠を追加", () => draw(boxes.length))}
      {btn("切り抜き・黒塗りに戻る", () => {
        setSheet(undefined);
        setBoxes([]);
        count(undefined);
        notify("");
        top();
      })}
      {!valid && label("枠が重なるか小さすぎます。囲み直してください。")}
      {!canFit && label("残り" + available + "枚です。一覧の別の下書きを先に整理してください。")}
      {boxes.map((b, i) => {
        const scale = Math.min(
          140 / (b.right - b.left),
          ((165 / (b.bottom - b.top)) * sheet.width) / sheet.height,
        );
        const v = (scale * sheet.height) / sheet.width;
        return (
          <View
            key={JSON.stringify(b)}
            style={{
              flexDirection: "row",
              gap: 10,
              alignItems: "center",
              padding: 8,
              backgroundColor: "white",
            }}
          >
            <View
              style={{
                width: scale * (b.right - b.left),
                height: v * (b.bottom - b.top),
                overflow: "hidden",
              }}
            >
              <Image
                accessibilityLabel={i + 1 + "枚目の範囲"}
                source={{ uri }}
                style={{
                  width: 1000 * scale,
                  height: 1000 * v,
                  left: -scale * b.left,
                  top: -v * b.top,
                }}
              />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              {btn(i + 1 + "枚目を囲み直す", () => draw(i))}
              {btn(i + 1 + "枚目の枠を外す", () => setBoxes(boxes.filter((_, n) => i !== n)))}
            </View>
          </View>
        );
      })}
      {!!boxes.length && valid && canFit && (
        <>
          {label(
            "全" +
              boxes.length +
              "枚 ・ " +
              (local
                ? "端末だけで読み取ります。"
                : "全件を AI 解析する場合の検出込み最大回数 " +
                  (boxes.length + Number(scan.split === "attempted")) +
                  "回（予約合計 約" +
                  ((boxes.length + Number(scan.split === "attempted")) * 0.2802864).toFixed(4) +
                  "米ドル）。利用枠によって途中で止まります。"),
          )}
          {btn("枠を確認して端末だけで読み取る", () => confirm(true), true)}
          {!local &&
            btn(
              scan.vision ? "枠を確認して画像解析の下書きへ" : "枠を確認して文字解析の下書きへ",
              () => confirm(false),
            )}
        </>
      )}
      {cancel}
      <Modal visible={drawing !== undefined} onRequestClose={() => draw(undefined)}>
        <ScrollView
          style={{ backgroundColor: "#132848" }}
          contentContainerStyle={{ padding: 14, gap: 14 }}
          scrollEnabled={false}
        >
          {label("1枚分の対角を指でなぞります。各辺64画素以上、面積1%以上が必要です。")}
          {canvas(true)}
          {drawing !== undefined &&
            boxes[drawing] &&
            btn("枠を少し小さくする", () => {
              const b = boxes[drawing];
              const next = boxes.slice();
              next[drawing] = {
                left: b.left + 4,
                right: b.right - 4,
                top: b.top + 4,
                bottom: b.bottom - 4,
              };
              if (sheet) {
                try {
                  checkedRegions(
                    { count: 1, uncertain: false, boxes: [next[drawing]] },
                    sheet.width,
                    sheet.height,
                  );
                } catch {
                  Alert.alert("これ以上小さくできません");
                  return;
                }
              }
              setBoxes(next);
              draw(undefined);
              notify("枠を縮めました。端が切れていないか確認してください。");
              top();
            })}
          {btn("囲むのをやめる", () => {
            draw(undefined);
            move(undefined);
          })}
        </ScrollView>
      </Modal>
    </>
  );
}
