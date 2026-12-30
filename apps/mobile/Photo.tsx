import { useEffect, useRef, useState } from "react";
import {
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

const device = requireNativeModule<{
  prepareReceipt(image: string, bounds: number[]): Promise<string>;
}>("KaimemoDevice");
type Box = [number, number, number, number];
type Mark = { box: Box; hide: boolean };
const whole: Box = [0, 0, 10000, 10000];
function rects(marks: Mark[]) {
  return [
    marks.filter((m) => !m.hide).at(-1)?.box ?? whole,
    ...marks.filter((m) => m.hide).map((m) => m.box),
  ];
}
export function Photo({
  original,
  offline,
  splitting,
  allowLocal,
  accept,
  busy,
}: {
  original: string;
  offline: boolean;
  splitting?: boolean;
  allowLocal?: boolean;
  accept: (png: string, onDevice?: boolean) => void;
  busy: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const [ratio, aspect] = useState(0);
  const [editing, edit] = useState(false);
  const [marks, change] = useState<Mark[]>([]);
  const [hide, mask] = useState(true);
  const [selection, select] = useState<Box>();
  const start = useRef([0, 0]);
  const [preview, show] = useState("");
  const [zoom, enlarge] = useState(false);
  const [error, warn] = useState("");
  const [shape, size] = useState(1);
  const uri = `data:image/jpeg;base64,${original}`;
  useEffect(() => {
    let live = true;
    Image.getSize(
      uri,
      (w, h) => {
        if (live) aspect(w / h);
      },
      () => {
        if (live) warn("原画像を開けません");
      },
    );
    if (!editing) {
      device
        .prepareReceipt(original, rects(marks).flat())
        .then((png) => {
          if (live)
            Image.getSize(
              `data:image/png;base64,${png}`,
              (w, h) => {
                if (live) {
                  size(w / h);
                  show(png);
                }
              },
              () => {
                if (live) warn("表示できません");
              },
            );
        })
        .catch(() => {
          if (live) warn("画像を作れません。範囲を変えるか撮り直してください。");
        });
    }
    return () => {
      live = false;
    };
  }, [editing, marks, original, uri]);
  const w = Math.min(width - 32, Math.max(120, height - 255) * ratio);
  const h = w / (ratio || 1);
  function point(e: GestureResponderEvent) {
    const { locationX: x, locationY: y } = e.nativeEvent;
    return [x / w, y / h].map((v) => Math.round(10000 * Math.max(0, Math.min(1, v))));
  }
  function box(e: GestureResponderEvent): Box {
    const [x, y] = point(e),
      [a, b] = start.current;
    return [Math.min(x, a), Math.min(y, b), Math.max(x, a), Math.max(y, b)];
  }
  function btn(label: string, fn: () => void, main = false) {
    return (
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={fn}
        style={{
          backgroundColor: main ? "#1957BF" : "#E1EEFF",
          borderRadius: 12,
          minHeight: 48,
          padding: 12,
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            fontSize: 16,
            fontWeight: "bold",
            textAlign: "center",
            color: main ? "white" : "#132848",
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  function close() {
    select(undefined);
    edit(false);
  }
  const px = zoom ? Math.max(width * 2, 800 * shape) : width - 46;
  const pic = (
    <Image
      source={{ uri: `data:image/png;base64,${preview}` }}
      resizeMode="contain"
      accessibilityLabel="確認用 PNG"
      style={{ alignSelf: "center", width: px, height: zoom ? px / shape : 310 }}
    />
  );
  return (
    <>
      <Text
        style={{
          fontWeight: "bold",
          fontSize: 19,
          color: "#1957BF",
          backgroundColor: "#E1EEFF",
          padding: 10,
        }}
      >
        {splitting ? "分割する画像を確認" : offline ? "仕上がり確認 ・ 送信なし" : "送信する画像"}
      </Text>
      {preview ? (
        <>
          {zoom ? <ScrollView horizontal>{pic}</ScrollView> : pic}
          {btn(zoom ? "全体に戻す" : "画像を拡大", () => enlarge(!zoom))}
        </>
      ) : (
        <Text style={{ color: "#132848", backgroundColor: "#fff" }}>
          {error || "画像を準備中…"}
        </Text>
      )}
      {btn("切り抜き・黒塗り（任意）", () => {
        show("");
        warn("");
        enlarge(false);
        edit(true);
      })}
      <Text style={{ padding: 12, backgroundColor: "#FFF0DB", color: "#733500", fontSize: 16 }}>
        位置情報などの付加情報を除去しました。写真に写った氏名・会員番号・カード番号は自動で消えません。
        {offline
          ? "この画像を端末だけで読み取ります。"
          : "個人情報が残っていたら送信せず、加工してください。"}
      </Text>
      {!!preview &&
        btn(
          splitting
            ? "この画像で枠を決める（送信なし）"
            : offline
              ? "この画像を端末で読み取る"
              : allowLocal
                ? "この画像を送信して AI で解析"
                : "この画像で解析",
          () => accept(preview),
          true,
        )}
      {allowLocal && !!preview && btn("AI に送らず端末で読み取る", () => accept(preview, true))}
      <Modal visible={editing} onRequestClose={close} animationType="none">
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            gap: 10,
            backgroundColor: "#132848",
          }}
        >
          <Text style={{ color: "white", fontSize: 16 }}>
            {hide ? "隠す部分" : "残す部分"}を指でなぞって囲みます
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {btn("黒塗り", () => mask(true), hide)}
            {btn("切り抜き", () => mask(false), !hide)}
          </View>
          {!!ratio && (
            <View
              testID="photo-canvas"
              accessible
              accessibilityLabel="加工する写真"
              style={{ width: w, height: h }}
              onStartShouldSetResponder={() => true}
              onResponderGrant={(e) => {
                start.current = point(e);
              }}
              onResponderMove={(e) => select(box(e))}
              onResponderTerminate={() => select(undefined)}
              onResponderRelease={(e) => {
                const b = box(e);
                select(undefined);
                if (b[2] - b[0] > 40 && b[3] - b[1] > 40 && marks.length < 20)
                  change([...marks, { box: b, hide }]);
              }}
            >
              <View pointerEvents="none">
                <Image source={{ uri }} style={{ width: w, height: h }} />
              </View>
              {rects(selection ? [...marks, { box: selection, hide }] : marks).map(
                ([l, t, r, b], i) => (
                  <View
                    key={[i, l, t, r, b].join(":")}
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      left: (l * w) / 10000,
                      top: (t * h) / 10000,
                      width: ((r - l) * w) / 10000,
                      height: ((b - t) * h) / 10000,
                      ...(i
                        ? { backgroundColor: "black" }
                        : { borderColor: "#2682FF", borderWidth: 3 }),
                    }}
                  />
                ),
              )}
            </View>
          )}
          <View style={{ flexDirection: "row", gap: 8 }}>
            {btn("元に戻す", () => change(marks.slice(0, -1)))}
            {btn("リセット", () => change([]))}
          </View>
          {btn("仕上がりを確認", close, true)}
          {marks.length >= 20 && (
            <Text style={{ color: "white" }}>20回まで。元に戻して調整できます。</Text>
          )}
        </View>
      </Modal>
    </>
  );
}
