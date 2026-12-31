import { Regions } from "./Regions";
import { Photo } from "./Photo";
import { interpret } from "@kaimemo/domain";
import { decimal } from "./number";
import * as vault from "expo-secure-store";
import { mode, owner } from "./mode";
import { receiptId, practiceReceipt } from "./samples";
import { calculate, minimized as redact, imageId, amount, productKey } from "@kaimemo/domain";
import {
  candidate,
  type Candidate,
  type ReceiptLine,
  type ReceiptReview,
  type ReceiptReviewLine,
  type ProductName,
  type NameResult,
  type ReceiptNameHistory,
  receiptReview,
  type Scan,
  type Row,
} from "@kaimemo/contracts";
import { CameraView, useCameraPermissions } from "expo-camera";
import { requireNativeModule } from "expo";
import * as Crypto from "expo-crypto";
import { useEffect, useState, useRef } from "react";
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  useWindowDimensions,
  Text,
  TextInput,
  View,
  useColorScheme,
} from "react-native";
import { Camera, Image as Gallery, PenLine } from "lucide-react-native";
import { api, Denied, Reauthenticate, Conflict } from "./session";
import { limit, verified, type BatchEdit, type Draft } from "./batch";
import {
  changePrintShop,
  findProductName,
  printedKey,
  printId,
  samePrint,
  reviewWithSources,
  receiptWireLines,
  displayedNames,
} from "./product-names";
import type { EditScan } from "./scans";

type Pixels = { image: string; raw: string };
const device = requireNativeModule<{
  sampleAsset(flyer: boolean): Promise<string>;
  flyerPage(data: string, pdf: boolean, index: number): Promise<Pixels>;
  pickReceipt(flyer: false): Promise<string[] | null>;
  readPrepared(png: string): Promise<string>;
  scanGallery(uri: string, vision: boolean): Promise<Pixels>;
  scanPhoto(photo: unknown, vision: boolean): Promise<Pixels>;
}>("KaimemoDevice");
type Props = {
  existing?: Row;
  productNames?: ProductName[];
  nameGeneration?: number;
  namesPending?: number;
  namesStatus?: NameResult["status"] | "offline";
  previousNames?: ReceiptNameHistory;
  family: string | null;
  splitUntil?: number;
  capacity?: number;
  analysisUntil?: number;
  rows: Row[];
  scan?: Scan;
  batch?: Draft[];
  registered?: (date: string) => void;
  checking?: (review: ReceiptReview) => Promise<void>;
  back?: () => void;
  manual: () => void;
  persist: (edit: EditScan) => Promise<void>;
  confirm: (id: string, value: unknown, job: string, review?: ReceiptReview) => void;
  refresh: () => void;
  top: () => void;
  cameraStart: boolean;
};
const setting = "receipt.method.v1";
const offline = mode === "offline";
const disclosure = offline
  ? "端末内で日本語を読み取ります。AI は未設定です。写真や文字は送信しません。原本と下書きは24時間で削除対象です。"
  : owner
    ? "端末での読み取りは無料です。AI は確認した文字または画像を Cloudflare AI Gateway 経由で Azure の GPT-6 Luna に送ります。費用が発生し、一時保持される場合があります。個人情報を除いてください。確定した明細は家族と共有します。"
    : "合成試験 ・ 送信先はローカル Worker の模擬解析です。実運用では Cloudflare の AI Gateway 経由で GPT-6 Luna に送ります。料金が発生し、一時保持される場合があります。";
const blank: ReceiptLine = {
  name: "",
  quantity: 1,
  size: 1,
  unit: "個",
  gross: 0,
  discount: 0,
  tax: "?",
  rate: "?",
};
function localCandidate(raw: string) {
  const lines = redact(raw);
  const found = interpret(lines.map((line) => line.replace(/^商品:/, "")));
  const shop = lines.find((line) => line.startsWith("店名:"));
  if (shop) found.shop = shop.slice(3);
  return candidate.safeParse(found).success ? found : interpret([]);
}
export function Receipt(props: Props) {
  const [selected, open] = useState<string>();
  const draft = props.batch?.find((d) => d.id === selected);
  if (!draft) return <Reader {...props} open={open} />;
  const close = () => {
    open(undefined);
    props.top();
  };
  async function update(edit: BatchEdit) {
    await props.persist({ type: "batch", edit });
  }
  return (
    <Reader
      key={draft.job}
      {...props}
      capacity={limit - (props.batch?.length ?? 1) + 1}
      batch={undefined}
      scan={draft}
      back={close}
      checking={async (review) => {
        await update({ type: "check", job: draft.job, review });
        close();
      }}
      persist={async (e) => {
        if (e.type === "forgetProductName") await props.persist(e);
        else if (e.type === "discard") {
          await update({ type: "cancelDraft", job: e.job });
          close();
        } else if (e.type === "result" || e.type === "edit")
          await update({ ...e, type: e.type === "edit" ? "amend" : "candidate" });
        else if (e.type === "retry") await update({ ...e, type: "replace" });
        else if (e.type === "batch") await update(e.edit);
        else throw Error("Invalid batch edit");
      }}
    />
  );
}
function Reader({
  family,
  productNames = [],
  nameGeneration,
  namesPending,
  namesStatus,
  previousNames,
  splitUntil,
  capacity = limit,
  analysisUntil,
  existing,
  scan,
  manual,
  persist,
  confirm,
  refresh,
  rows,
  top,
  cameraStart,
  batch = [],
  registered,
  checking,
  back,
  open,
}: Props & { open?: (id: string) => void }) {
  const [stopped, stop] = useState(false);
  const local =
    !!scan?.deviceOnly ||
    offline ||
    (owner && (stopped || !analysisUntil || analysisUntil * 1000 <= Date.now() + 30000));
  const explanation = scan?.deviceOnly
    ? "この下書きは端末内だけで読み取ります。家族に共有するのは確定した明細だけです。"
    : owner && local
      ? "AI は利用停止中です。画像と原文は端末だけに保存し、確定した明細を家族に共有します。"
      : owner && analysisUntil
        ? "AI 試用（最長7日）・" +
          new Date(analysisUntil * 1000).toLocaleString("ja-JP") +
          "まで。" +
          disclosure +
          " 結果不明でも料金が発生し、再解析は別料金になる場合があります。"
        : disclosure;
  const demo = mode === "demo";
  const dark = useColorScheme() === "dark",
    ink = dark ? "#EDF4FF" : "#132848",
    paper = dark ? "#172C4B" : "white",
    blue = dark ? "#ACCEFF" : "#1957BF";
  const card = { backgroundColor: paper, borderRadius: 18, gap: 10, padding: 14 };
  const row = { flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" } as const;
  const [permission, request] = useCameraPermissions();
  const [camera, setCamera] = useState(false);
  const [group, grouping] = useState(false);
  const [continuous, series] = useState(false);
  const [ready, setReady] = useState(false);
  const cameraView = useRef<CameraView>(null);
  const [busy, status] = useState("");
  const [error, warn] = useState("");
  const [turn, rotate] = useState(0);
  const [source, correct] = useState<string>();
  const [large, enlarge] = useState(false);
  const [linesOnly, byLine] = useState(false);
  const { width } = useWindowDimensions();
  const [vision, choose] = useState(() => !demo && vault.getItem(setting) === "image");
  const [settings, configure] = useState(false);
  const [dictionary, manageNames] = useState(false);
  const [printedLine, editPrintedLine] = useState<number>();
  const [nameSearch, searchNames] = useState("");
  const [sending, consent] = useState<Scan[]>();
  function blanks(v?: Candidate): Record<string, string> {
    return Object.fromEntries((v?.missing ?? []).map((id) => [id, ""]));
  }
  const [digits, typing] = useState<Record<string, string>>(() => blanks(scan?.review));
  const bad = Object.entries(digits).some(([id, s]) => !valid(id, s));
  function valid(id: string, s: string) {
    const n = decimal(s);
    return (
      n !== null &&
      (id.startsWith("q") ? n > 0 && n <= 9999 : id.startsWith("sz") ? n > 0 && n <= 999999 : true)
    );
  }
  const [zoom, expand] = useState(false);
  const saved =
    existing?.value.kind === "purchase" && existing.value.receipt ? existing.value : undefined;
  const [edit, set] = useState<ReceiptReview | undefined>(() =>
    saved?.receipt
      ? {
          ...saved.receipt,
          shop: saved.shop,
          date: saved.date,
          confidence: "要確認",
          lines: saved.receipt.lines.map((line, index) => {
            const local = existing && displayedNames(existing, previousNames)?.get(index);
            return local
              ? { ...line, name: local.display, sourceName: local.source, displayOnly: true }
              : line;
          }),
        }
      : scan?.review
        ? { ...scan.review, missing: undefined }
        : undefined,
  );
  const mounted = useRef(true);
  const locked = useRef(false);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  async function guard(label: string, run: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    status(label);
    warn("");
    try {
      await run();
    } catch (e) {
      if (e instanceof Denied || e instanceof Reauthenticate) refresh();
      if (owner && label.includes("AI")) stop(true);
      warn(
        e instanceof Conflict
          ? "同じ処理を続けられません。利用枠や期限を確認してください。"
          : e instanceof Error && e.message === "Duplicate"
            ? "この画像は登録済みです。"
            : !local && label.includes("AI")
              ? owner
                ? "AI の結果を確認できません。再解析は別料金になる場合があります。端末での読み取りか手入力も選べます。"
                : "AIに接続できません。再試行するか手入力してください。"
              : "読み取れません。鮮明な JPEG・PNG（8MB・1600万画素まで）を選び直すか手入力してください。",
      );
    } finally {
      status("");
      locked.current = false;
      top();
    }
  }
  async function accept(pixels: Pixels, many = false) {
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, pixels.image);
    if (mounted.current) {
      const scan = {
        split: group ? ("pending" as const) : undefined,
        raw: pixels.raw,
        vision,
        image: pixels.image,
        id: imageId(hash),
        job: Crypto.randomUUID(),
        expires: Date.now() + 24 * 3600000,
      };
      await persist(
        many ? { type: "batch", edit: { type: "append", scan } } : { type: "new", scan },
      );
    }
  }
  const batchEdit = (edit: BatchEdit) => persist({ type: "batch", edit });
  const gallery = () =>
    guard("端末で読み取り中…", async () => {
      const uris = await device.pickReceipt(false);
      if (!uris?.length) return;
      if (uris.length + batch.length > limit) {
        warn("一度に保存できるのは10枚までです。枚数を減らしてください。");
        return;
      }
      const failures: string[] = [];
      for (const [i, uri] of uris.entries()) {
        if (!mounted.current) return;
        status(`読み取り中　${i + 1} / ${uris.length}`);
        try {
          await accept(
            await device.scanGallery(uri, vision || group),
            batch.length + uris.length > 1,
          );
        } catch (e) {
          if (e instanceof Reauthenticate || e instanceof Denied) throw e;
          failures.push(
            i +
              1 +
              "枚目 ・ " +
              (e instanceof Error && e.message === "Duplicate"
                ? "重複のため除外"
                : "読み取り・保存失敗。選び直してください"),
          );
        }
      }
      warn(failures.join("\n"));
    });
  function showCamera() {
    void guard("カメラを準備中", async () => {
      setReady(false);
      if (permission?.granted || (await request()).granted) setCamera(true);
      else warn("カメラが許可されていません。画像選択や手入力も使えます。");
    });
  }
  const initial = useRef(cameraStart && !scan && (!!family || local));
  useEffect(() => {
    if (initial.current) {
      initial.current = false;
      showCamera();
    }
  });
  async function analyze(s: Scan, png?: string, onDevice = false) {
    if (s.split || (s.deviceOnly && !local)) throw Error("Review again");
    if (Boolean(s.vision) !== Boolean(png) || Date.now() >= s.expires) throw Error("Review again");
    if (
      owner &&
      !local &&
      !onDevice &&
      (!analysisUntil || analysisUntil * 1000 <= Date.now() + 30000)
    )
      throw Error("Trial expired");
    const body = png
      ? { job: s.job, mode: "image", consent: "image-v1", mime: "image/png", image: png }
      : { job: s.job, mode: "text", consent: "text-v1", text: redact(s.corrected ?? s.raw) };
    const result =
      local || onDevice
        ? { job: s.job, candidate: localCandidate(s.corrected ?? s.raw) }
        : await api(`/families/${family}/luna`, "POST", body);
    if (result.job !== s.job) throw Error("Unexpected response");
    const review = candidate.parse(result.candidate);
    if (!mounted.current) return;
    if (batch.length) {
      await batchEdit({ type: "candidate", job: s.job, review });
      return;
    }
    await persist({ type: "result", job: s.job, review });
    typing(blanks(review));
    set({ ...reviewWithSources(review), missing: undefined });
  }
  function button(label: string, fn: () => void, primary = false, id = label) {
    return (
      <Pressable
        key={id}
        testID={id}
        disabled={!!busy}
        accessibilityRole="button"
        onPress={fn}
        style={{
          ...row,
          minHeight: 50,
          justifyContent: "center",
          padding: 12,
          borderRadius: 14,
          backgroundColor: primary ? "#1957BF" : dark ? "#233E69" : "#E1EEFF",
        }}
      >
        {label === "レシートを撮る" ? (
          <Camera color="white" />
        ) : label === "画像を選択" ? (
          <Gallery color={blue} />
        ) : label === "手入力で登録" ? (
          <PenLine color={blue} />
        ) : null}
        <Text style={{ color: primary ? "white" : blue, fontSize: 16, fontWeight: "bold" }}>
          {label}
        </Text>
      </Pressable>
    );
  }
  function note(s: string, heading = false) {
    return (
      <Text
        style={{ color: ink, fontSize: heading ? 19 : 15, fontWeight: heading ? "bold" : "normal" }}
      >
        {s}
      </Text>
    );
  }
  function notice(s: string) {
    return (
      <Text
        accessibilityLiveRegion="polite"
        style={{
          backgroundColor: "#FFF1DC",
          padding: 12,
          borderRadius: 12,
          color: "#8F400B",
          fontWeight: "bold",
        }}
      >
        {s}
      </Text>
    );
  }
  function input(
    label: string,
    value: string | number,
    change: (s: string) => void,
    id: string,
    numeric = false,
  ) {
    return (
      <View style={{ minWidth: 105, flexGrow: 1, gap: 4 }}>
        {note(label)}
        <TextInput
          testID={id}
          accessibilityLabel={label}
          editable={!busy}
          maxLength={numeric ? 32 : 80}
          keyboardType={numeric ? "number-pad" : "default"}
          value={numeric ? (digits[id] ?? String(value)) : String(value)}
          onChangeText={(s) => {
            if (!numeric) return change(s);
            typing((old) => ({ ...old, [id]: s }));
            if (valid(id, s)) change(String(decimal(s)));
          }}
          style={{
            fontSize: 16,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: "#8197B5",
            padding: 10,
            color: ink,
            minHeight: 50,
          }}
        />
        {numeric &&
          digits[id] !== undefined &&
          !valid(id, digits[id]) &&
          notice("整数を確認してください（例 1,200）")}
      </View>
    );
  }
  const summary =
    !bad && edit && !edit.lines.some((l) => l.name === "要入力") ? calculate(edit.lines) : null;
  const masked = scan ? redact(scan.corrected ?? scan.raw) : [];
  function finish(s: Scan | undefined, v: ReceiptReview) {
    if (locked.current) return;
    const computed = calculate(v.lines);
    if (
      !computed ||
      computed.total !== v.total ||
      !receiptReview.safeParse(v).success ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time)
    ) {
      Alert.alert("要確認", "日時、店名、明細、値引き、税区分と合計を確認してください。");
      return;
    }
    const duplicate = rows.some(
      (r) =>
        r.id !== existing?.id &&
        r.value.kind === "purchase" &&
        r.value.date === v.date &&
        productKey(r.value.shop) === productKey(v.shop) &&
        amount(r.value) === v.total,
    );
    const wire = receiptWireLines(v.lines, computed.values);
    Alert.alert(
      duplicate
        ? "同じ購入の可能性があります"
        : offline
          ? "端末の支出に登録"
          : demo
            ? "練習の支出に登録"
            : "家族の支出に登録",
      `${v.shop}　${computed.total}円\n${existing ? "明細と税区分を更新します。" : offline ? "端末内のみ。原本と初回候補は24時間・最新10件まで。" : demo ? "この端末だけに保存します。見本の原文と初回候補は取込から24時間で削除対象になります。" : "原画像・原文・初回候補は端末のみ、取込から24時間・最新10件まで。家族には共有されません。"}`,
      [
        { text: "戻る" },
        {
          text: duplicate ? "別の購入として確定" : "確定する",
          onPress: () =>
            confirm(
              existing?.id ?? s?.id ?? "",
              {
                kind: "purchase",
                shop: v.shop,
                date: v.date,
                status: "confirmed",
                receipt: { time: v.time, total: v.total, lines: wire.details },
                lines: wire.lines,
              },
              s?.job ?? "",
              v,
            ),
        },
      ],
    );
  }
  const namesAvailable = !demo && !existing;
  const canRemember = namesAvailable && (!family || nameGeneration !== undefined);
  function deleteName(item: ProductName) {
    Alert.alert(
      "補正名を解除しますか？",
      `${item.shop} ／ ${item.source}。確定済みの明細はそのまま残ります。`,
      [
        { text: "戻る" },
        {
          text: "解除",
          onPress: () =>
            guard("解除中…", async () => {
              await persist({ type: "forgetProductName", row: item, generation: nameGeneration });
              if (family) refresh();
            }),
        },
      ],
    );
  }
  if (dictionary) {
    const matches = productNames.filter((n) =>
      printedKey(`${n.shop} ${n.source} ${n.display ?? ""}`).includes(printedKey(nameSearch)),
    );
    return (
      <>
        {note("覚えた商品名", true)}
        {note(
          family
            ? "この家族の端末で共有します。間違った補正は解除して、次のレシートで覚え直せます。"
            : "この端末で使います。間違った補正は解除して、次のレシートで覚え直せます。",
        )}
        {family &&
          nameGeneration === undefined &&
          notice("家族の辞書に接続できていません。同期してから使えます。")}
        {!!namesPending && note(`辞書の未送信変更 ・ ${namesPending}件`)}
        {namesStatus === "offline" && notice("辞書の同期に失敗しました。次の接続でやり直せます。")}
        {namesStatus === "stale" &&
          notice("別の端末で補正が解除されました。辞書を確認してから変更し直してください。")}
        {namesStatus === "full" &&
          notice("辞書または未送信変更が上限です。同期または不要な補正の解除をしてください。")}
        {family && button("辞書を同期する", refresh)}
        {input("店舗名・商品名で検索", nameSearch, searchNames, "product-name-search")}
        {error && notice(error)}
        {button("取込に戻る", () => manageNames(false))}
        {!matches.length && note("一致する補正名はありません")}
        {matches.length > 30 && note("先頭30件を表示しています。検索で絞り込めます。")}
        {matches.slice(0, 30).map((n) => (
          <View key={printId(n.shop, n.source)} style={card}>
            {note(n.shop + " ／ " + n.source)}
            {note(n.display ?? "候補が衝突したため補完停止中")}
            {button("この補正を解除", () => deleteName(n))}
          </View>
        ))}
      </>
    );
  }
  function namesButton() {
    return (
      namesAvailable &&
      button("覚えた商品名", () => {
        manageNames(true);
        top();
      })
    );
  }
  function preferences() {
    return button(vision ? "OCR 設定 ・ 画像" : "OCR 設定 ・ 端末", () => {
      configure(true);
      top();
    });
  }
  if (settings)
    return (
      <>
        {note("レシートの読み取り方式", true)}
        {note(explanation)}
        {note("次に取り込む画像から適用します。保存済みの下書きは変更されません。")}
        {note(
          local
            ? "写真をすぐに読み取ります。文字は後から直せます。"
            : "端末で日本語 OCR 後、補正・確認した許可行だけを送ります。画像は送りません。",
        )}
        {button(
          "端末 OCR（標準）",
          () => {
            vault.setItem(setting, "text");
            choose(false);
            configure(false);
          },
          !vision,
        )}
        {note(
          local
            ? "写真全体を確認してから端末で読み取ります。切り抜きと黒塗りは任意です。"
            : "写真全体を確認してから送ります。切り抜きと黒塗りは任意です。個人情報は自動で消えません。",
        )}
        {button(
          local ? "画像を確認してから OCR" : "画像 OCR を選択",
          () => {
            vault.setItem(setting, "image");
            choose(true);
            configure(false);
          },
          vision,
        )}
        {button("戻る", () => configure(false))}
      </>
    );
  if (sending)
    return (
      <>
        {note(local ? "端末で読み取った内容" : "文字の送信前確認", true)}
        {note(explanation)}
        {note(
          local
            ? "対応する行だけを端末で変換します。不足分は後から入力してください。"
            : "画像は送りません。個人情報の除外は完全ではありません。全件を確認してください。",
        )}
        {button("訂正に戻る", () => {
          consent(undefined);
          top();
        })}
        {sending.map((d, i) => (
          <View key={d.job} style={card}>
            {note(`${i + 1}枚目`, true)}
            {note(redact(d.corrected ?? d.raw).join("\n"))}
          </View>
        ))}
        {button(
          owner && !local ? "この文字を送信して AI で解析" : "この内容で解析",
          () =>
            guard(local ? "端末で変換中…" : "AI で解析中…", async () => {
              consent(undefined);
              for (const [i, d] of sending.entries()) {
                if (!mounted.current) return;
                status(`${i + 1}枚目を解析中…`);
                try {
                  await analyze(d);
                } catch (e) {
                  if (!batch.length || e instanceof Reauthenticate || e instanceof Denied) throw e;
                  await batchEdit({ type: "failed", job: d.job });
                  if (owner) throw e;
                }
              }
            }),
          true,
        )}
      </>
    );
  if (scan?.split)
    return (
      <Regions
        key={scan.job}
        scan={scan}
        family={family}
        until={mode === "e2e" ? Number.MAX_SAFE_INTEGER : (splitUntil ?? 0) * 1000}
        local={local}
        available={capacity}
        persist={batchEdit}
        back={back}
        top={top}
        refresh={refresh}
        discard={() => persist({ type: "discard", job: scan.job })}
      />
    );
  const splitAction =
    scan &&
    !edit &&
    !existing &&
    !demo &&
    !scan.deviceOnly &&
    button("複数のレシートを分割", () =>
      guard("分割準備中…", () => batchEdit({ type: "partition", job: scan.job })),
    );
  if (scan?.vision && !edit && !existing)
    return (
      <>
        {busy && notice(busy)}
        {error && notice(error)}
        {back && button("一覧に戻る", back)}
        {note(explanation)}
        {splitAction}
        <Photo
          key={scan.job}
          original={scan.image}
          offline={local}
          busy={!!busy}
          allowLocal={owner && !local}
          accept={(png, onDevice) =>
            guard(local || onDevice ? "端末で読み取り中…" : "画像 AI で解析中…", async () => {
              if (local || onDevice) {
                const preparedText = await device.readPrepared(png);
                await persist({
                  type: "retry",
                  job: scan.job,
                  next: Crypto.randomUUID(),
                  preparedText,
                });
              } else await analyze(scan, png);
              top();
            })
          }
        />
        {!local &&
          !!error &&
          button("新規ジョブを準備", () =>
            guard("再確認", () =>
              persist({ type: "retry", job: scan.job, next: Crypto.randomUUID() }),
            ),
          )}
        {button("取消・画像を削除", () =>
          guard("削除中…", () => persist({ type: "discard", job: scan.job })),
        )}
        {button("手入力で登録", manual)}
      </>
    );
  if (batch.length && !camera) {
    const selected = batch.filter((d) => d.state === "checked");
    const pending = batch.filter(
      (d) =>
        !d.split &&
        (!d.deviceOnly || local) &&
        !d.vision &&
        !d.review &&
        redact(d.corrected ?? d.raw).length,
    );
    const labels = {
      waiting: local ? "確認待ち" : "送信待ち",
      failed: owner ? "結果不明 ・ 再解析は別料金の可能性" : "失敗 ・ 再試行可",
      review: "要確認",
      checked: "確認済み ・ 登録対象",
    };
    const total = selected.reduce((sum, d) => sum + (d.review?.total ?? 0), 0);
    return (
      <>
        {note(`レシート一覧 ・ ${batch.length}枚`, true)}
        {busy && notice(busy)}
        {error && notice(error)}
        {note("1枚の写真に複数のレシートがある場合は、送信前に開いて分割してください。")}
        {!!selected.length &&
          button(
            `確認済みの${selected.length}件を登録`,
            () =>
              Alert.alert(
                "登録前の確認",
                selected
                  .map(
                    (d) =>
                      `${d.review?.date} ${d.review?.time}　${d.review?.shop}　${d.review?.total}円`,
                  )
                  .join("\n") +
                  "\n合計 " +
                  total +
                  "円 ・ 原本はこの端末だけに24時間、最新10件まで。",
                [
                  { text: "戻る" },
                  {
                    text: "確定する",
                    onPress: () =>
                      guard("保存中…", async () => {
                        try {
                          await batchEdit({ type: "register", jobs: selected.map((d) => d.job) });
                          registered?.(selected[0].review?.date ?? "");
                        } catch {
                          warn(
                            "重複の可能性、期限切れ、または保存エラーです。日時・店・合計と空き容量を確認してください。",
                          );
                        }
                      }),
                  },
                ],
              ),
            true,
          )}
        {!!pending.length &&
          button(
            local
              ? `端末で明細を作る（${pending.length}枚）`
              : `送信内容を確認（${pending.length}枚）`,
            () => {
              consent(pending);
              top();
            },
            true,
          )}
        {batch.map((d, i) => (
          <View key={d.job} style={card}>
            {note(
              `${i + 1}枚目 ・ ${d.split ? "分割待ち" : d.deviceOnly && !d.review ? "端末のみ" : labels[d.state]}`,
              true,
            )}
            {(d.split || d.deviceOnly || d.part) && (
              <Image
                accessibilityLabel={i + 1 + "枚目の画像"}
                source={{ uri: "data:image/jpeg;base64," + d.image }}
                resizeMode="contain"
                style={{ height: 96 }}
              />
            )}
            {note(
              d.split
                ? "枠を確認して個別に切り出してください。"
                : d.review
                  ? `${d.review.date} ${d.review.time}　${d.review.shop}　${d.review.total ?? "未読"}円`
                  : d.vision
                    ? "画像 ・ 開いて確認してください"
                    : redact(d.corrected ?? d.raw)
                        .slice(0, 2)
                        .join("　") || "文字なし ・ 訂正してください",
            )}
            {d.review &&
              calculate(d.review.lines)?.total !== d.review.total &&
              notice("合計が合いません。値引き・税を確認してください。")}
            {button(
              "開いて照合",
              () => {
                open?.(d.id);
                top();
              },
              false,
              `review-${i}`,
            )}
            {d.state === "checked" &&
              button("登録対象から外す", () =>
                guard("保存中…", () => batchEdit({ type: "uncheck", job: d.job })),
              )}
            {button("取消・削除", () =>
              Alert.alert("この画像と候補を削除しますか？", "登録されません。", [
                { text: "戻る" },
                {
                  text: "削除",
                  onPress: () =>
                    guard("削除中…", async () => {
                      await batchEdit({ type: "cancelDraft", job: d.job });
                    }),
                },
              ]),
            )}
          </View>
        ))}
        {namesButton()}
        {batch.length < limit && preferences()}
        {batch.length < limit && button("画像を追加", gallery)}
        {batch.length < limit &&
          button("続けて撮影", () => {
            series(true);
            showCamera();
          })}
        {button("手入力で登録", manual)}
      </>
    );
  }
  if (demo && !existing && !scan) {
    const registered = rows.some((r) => r.id === receiptId);
    return (
      <>
        {busy && notice(busy)}
        {error && notice("見本を読み取れません。再試行するか手入力してください。")}
        <View style={card}>
          {note("見本レシート", true)}
          {note("日本語の文字を端末で読み取り、模擬解析します。外部送信はありません。")}
          {registered
            ? notice("見本は登録済みです。再度試すには練習をリセットしてください。")
            : button(
                "見本レシートを解析",
                () =>
                  guard("端末で読み取り中…", async () => {
                    const pixels = await device.flyerPage(
                      await device.sampleAsset(false),
                      false,
                      0,
                    );
                    if (!pixels.raw.trim()) throw Error();
                    const result = practiceReceipt(pixels.raw);
                    if (mounted.current)
                      await persist({
                        type: "new",
                        scan: {
                          split: group ? ("pending" as const) : undefined,
                          raw: pixels.raw,
                          image: pixels.image,
                          id: receiptId,
                          job: Crypto.randomUUID(),
                          expires: Date.now() + 86400000,
                          ...result,
                        },
                      });
                  }),
                true,
              )}
        </View>
        {button("手入力で登録", manual)}
      </>
    );
  }
  if (!family && !demo && !local)
    return (
      <>
        {notice("練習用・同期なし。レシート解析には家族の選択と接続が必要です。")}
        {button("手入力で登録", manual, true)}
      </>
    );
  return (
    <>
      {busy && notice(busy)}
      {error && notice(error)}
      {back && button("一覧に戻る", back)}
      {!scan && !existing ? (
        <>
          {camera ? (
            <>
              <CameraView
                ref={cameraView}
                style={{ height: 320 }}
                facing="back"
                onCameraReady={() => setReady(true)}
                onMountError={() => {
                  setCamera(false);
                  warn("カメラを起動できません。画像選択をお試しください。");
                }}
              />
              {ready &&
                button(
                  "撮影する",
                  () =>
                    guard("端末で読み取り中…", async () => {
                      const photo = await cameraView.current?.takePictureAsync({
                        pictureRef: true,
                      });
                      if (!photo) throw Error();
                      try {
                        await accept(
                          await device.scanPhoto(photo, vision || group),
                          continuous || !!batch.length,
                        );
                      } finally {
                        photo.release();
                        if (!continuous || batch.length + 1 >= limit) setCamera(false);
                      }
                    }),
                  true,
                )}
              {button(continuous ? "撮影を終える" : "撮影をやめる", () => {
                setCamera(false);
                series(false);
              })}
              {!batch.length && !continuous && button("連続撮影に切り替え", () => series(true))}
              {continuous && note(`連続撮影 ・ ${batch.length} / 10 枚`)}
            </>
          ) : (
            <>
              <View
                style={{ ...card, backgroundColor: "#163968", alignItems: "center", padding: 24 }}
              >
                <Camera color="#FFE589" size={48} />
                <Text style={{ color: "white", fontWeight: "bold", fontSize: 17 }}>
                  レシート全体を枠に合わせてください
                </Text>
                <Text style={{ color: "white" }}>
                  {owner && local
                    ? "端末 OCR ・ AI 停止中"
                    : local
                      ? "端末内で読み取り ・ 外部送信なし"
                      : owner
                        ? "日本語 OCR ・ 送信前に確認"
                        : "合成画像のみ ・ 日本語 OCR 同梱"}
                </Text>
              </View>
              {button(
                group ? "分割モード ・ 1枚ずつに戻す" : "1枚の写真に複数 ・ 分割して取込",
                () => grouping(!group),
              )}
              {group && note("撮影または画像を選ぶと、認識前に分割範囲を確認します。")}
              {button("レシートを撮る", showCamera, true)}
              {button("画像を選択", gallery)}
            </>
          )}
          {button("手入力で登録", manual)}
          {owner && note(local ? explanation : "AI 試用 ・ 最長7日。送信前に確認できます。")}
          {!camera && preferences()}
          {!camera && namesButton()}
          {note(
            local
              ? "最大10枚 ・ 長押しで複数選択。内容を確認してから登録してください。"
              : "最大10枚 ・ 長押しで複数選択。送信前に内容を確認できます。",
          )}
        </>
      ) : (
        <>
          {notice(
            existing
              ? "レシート購入を編集 ・ 税区分と合計を照合してください"
              : demo
                ? "模擬解析 ・ 未確定　練習日は取込日です"
                : edit
                  ? `未確定 ・ 信頼度　${edit.confidence}　原画像と照合`
                  : "未確定 ・ 画像と原文はこの端末のみ",
          )}
          {splitAction}
          {scan &&
            !scan.vision &&
            !scan.raw.trim() &&
            notice("文字を検出できません。画像を破棄して撮り直すか、手入力してください。")}
          {scan?.vision && note("画像からの AI 候補", true)}
          {edit &&
            note(
              summary && summary.total === edit.total
                ? `合計一致　${summary.total}円`
                : `要確認 ・ 合計不一致または税区分不明　計算 ${summary?.total ?? "—"}円`,
              true,
            )}
          {scan &&
            button(
              zoom ? "原画像を閉じる" : scan.vision ? "原画像を見る" : "原画像・OCR原文を見る",
              () => expand(!zoom),
            )}
          {scan && zoom && (
            <View style={card}>
              {large ? (
                <ScrollView horizontal>
                  <Image
                    source={{ uri: `data:image/jpeg;base64,${scan.image}` }}
                    resizeMode="contain"
                    style={{ width: width * 1.7, height: width * 2.25 }}
                    accessibilityLabel="拡大したレシート"
                  />
                </ScrollView>
              ) : (
                <Image
                  source={{ uri: `data:image/jpeg;base64,${scan.image}` }}
                  resizeMode="contain"
                  style={{
                    height: turn % 2 ? 260 : 410,
                    transform: [{ rotate: `${turn * 90}deg` }],
                  }}
                  accessibilityLabel="レシート原画像"
                />
              )}
              {button(large ? "元の大きさ" : "原画像を拡大", () => enlarge(!large))}
              {!scan.vision && note("端末の日本語 OCR 原文", true)}
              {note(scan.raw)}
              {!large && button("画像を回転して見る", () => rotate((turn + 1) % 4))}
            </View>
          )}
          {!edit && scan ? (
            <>
              <View style={card}>
                {note(
                  scan.corrected !== undefined
                    ? local
                      ? "訂正後の読み取り"
                      : "訂正後の送信内容（マスク済み）"
                    : local
                      ? "端末で変換できる行"
                      : "AI に渡す内容",
                  true,
                )}
                {note(
                  masked.join("\n") ||
                    (local
                      ? "対応する行がありません。明細を手で入力できます。"
                      : "送信できる項目がありません"),
                )}
              </View>
              {note("画像は送りません。店名:○○店、商品:品名1個100円 の形式にも対応します。")}
              {source === undefined ? (
                button("読み取りを訂正", () => {
                  const text = scan.corrected ?? scan.raw;
                  byLine(text.split("\n").length <= 24);
                  correct(text);
                })
              ) : (
                <View style={card}>
                  {note(
                    local
                      ? "読み取りを修正 ・ 原文は保持します"
                      : "送信用の読み取りを修正 ・ 原文は保持します",
                  )}
                  {source.split("\n").length <= 24 &&
                    button(linesOnly ? "全文で編集" : "行ごとに編集", () => byLine(!linesOnly))}
                  {linesOnly ? (
                    source.split("\n").map((line, i) => (
                      <TextInput
                        key={String(i)}
                        testID={`ocr-line-${i}`}
                        accessibilityLabel={`読み取り ${i + 1}行目`}
                        editable={!busy}
                        selectTextOnFocus
                        style={{
                          color: ink,
                          borderWidth: 1,
                          borderRadius: 10,
                          borderColor: blue,
                          minHeight: 50,
                          padding: 10,
                          fontSize: 16,
                        }}
                        value={line}
                        onChangeText={(value) => {
                          const fields = source.split("\n");
                          fields[i] = value.replace(/[\r\n]/g, " ");
                          const next = fields.join("\n");
                          if (next.length <= 12000) correct(next);
                        }}
                      />
                    ))
                  ) : (
                    <TextInput
                      multiline
                      accessibilityLabel="OCR訂正"
                      style={{
                        color: ink,
                        borderColor: blue,
                        borderWidth: 1,
                        padding: 12,
                        borderRadius: 12,
                        minHeight: 160,
                      }}
                      maxLength={12000}
                      value={source}
                      onChangeText={correct}
                    />
                  )}
                  {button(local ? "訂正して確認" : "訂正して送信内容を確認", () =>
                    guard("保存中…", () =>
                      persist({
                        type: "retry",
                        job: scan.job,
                        next: Crypto.randomUUID(),
                        corrected: source,
                      }),
                    ),
                  )}
                  {button("訂正をやめる", () => correct(undefined))}
                </View>
              )}
              {owner &&
                !local &&
                source === undefined &&
                button("AI に送らず端末で明細を作る", () =>
                  guard("端末で変換中…", () => analyze(scan, undefined, true)),
                )}
              {source === undefined &&
                (local || !!masked.length) &&
                button(
                  local ? "端末で明細を作る" : "AIで候補を作成",
                  () => {
                    consent([scan]);
                    top();
                  },
                  true,
                )}
              {!!error &&
                !local &&
                button("新しい解析で再試行", () =>
                  guard("AI 再試行", () =>
                    persist({ type: "retry", job: scan.job, next: Crypto.randomUUID() }),
                  ),
                )}
            </>
          ) : (
            edit && (
              <>
                <View style={card}>
                  {input("店名", edit.shop, (shop) => set(changePrintShop(edit, shop)), "shop-ai")}
                  <View style={row}>
                    {input("購入日", edit.date, (date) => set({ ...edit, date }), "date-ai")}
                    {input("時刻（HH:MM）", edit.time, (time) => set({ ...edit, time }), "time-ai")}
                  </View>
                  {input(
                    "レシートの税込合計",
                    edit.total ?? "",
                    (s) => set({ ...edit, total: s ? Number(s) : null }),
                    "total-ai",
                    true,
                  )}
                </View>
                {previousNames &&
                  note(
                    previousNames.lines
                      .map(({ source, display }) => `登録時の表記 ・ ${source} → ${display}`)
                      .join("\n"),
                  )}
                {edit.lines.map((l, i) => {
                  const patch = (p: Partial<ReceiptReviewLine>) =>
                    set({
                      ...edit,
                      lines: edit.lines.map((x, j) => (j === i ? { ...l, ...p } : x)),
                    });
                  const sourceName = l.sourceName ?? l.name;
                  const oneSource =
                    edit.lines.filter((x) => samePrint(x.sourceName ?? x.name, sourceName))
                      .length === 1;
                  const rule =
                    canRemember &&
                    scan &&
                    oneSource &&
                    l.sourceName &&
                    findProductName(productNames, {
                      shop: edit.shop,
                      source: sourceName,
                      size: l.size,
                      unit: l.unit,
                    });
                  const applyName = (display: string) =>
                    Alert.alert(
                      "同じ店舗の商品ですか？",
                      `${edit.shop} ／ ${sourceName} → ${display}。支店とレシート表記を照合してください。`,
                      [
                        { text: "戻る" },
                        {
                          text: "補正名を使う",
                          onPress: () =>
                            patch({
                              name: display,
                              sourceName,
                              appliedAt: edit.shop,
                              displayOnly: true,
                              rememberAt: undefined,
                            }),
                        },
                      ],
                    );
                  const rememberName = () =>
                    Alert.alert(
                      "この店舗の補正名を覚えますか？",
                      `${edit.shop} ／ ${sourceName} → ${l.name}。印字の表記と支店を確認してください。この購入を確定すると${family ? "家族の辞書に同期します。" : "端末に記憶します。"}`,
                      [
                        { text: "戻る" },
                        {
                          text: "確定時に覚える",
                          onPress: () =>
                            patch({
                              sourceName,
                              rememberAt: edit.shop,
                              rememberGeneration: nameGeneration,
                              appliedAt: undefined,
                            }),
                        },
                      ],
                    );
                  return (
                    <View key={String(i)} style={card}>
                      {note(`明細 ${i + 1} ・ 税込 ${summary?.values[i] ?? "—"}円`, true)}
                      {input(
                        "商品名",
                        l.name,
                        (name) =>
                          patch({
                            name,
                            sourceName: l.sourceName,
                            rememberAt: undefined,
                            appliedAt: undefined,
                          }),
                        `name${i}`,
                      )}
                      {l.sourceName &&
                        !samePrint(l.name, l.sourceName) &&
                        note("元の表記 ・ " + l.sourceName)}
                      {namesAvailable &&
                        scan &&
                        l.sourceName &&
                        !l.appliedAt &&
                        !samePrint(l.name, sourceName) &&
                        (printedLine === i
                          ? input(
                              "印字された商品名",
                              sourceName,
                              (sourceName) => patch({ sourceName, rememberAt: undefined }),
                              `printed-name-${i}`,
                            )
                          : button(
                              "印字の表記を直す",
                              () => editPrintedLine(i),
                              false,
                              `edit-printed-${i}`,
                            ))}
                      {l.appliedAt && note("補正名を適用済み")}
                      {(l.appliedAt || l.displayOnly) &&
                        button(
                          "元の表記に戻す",
                          () =>
                            patch({
                              name: sourceName,
                              displayOnly: undefined,
                              appliedAt: undefined,
                              rememberAt: undefined,
                            }),
                          false,
                          `undo-name-${i}`,
                        )}
                      {!l.appliedAt &&
                        rule &&
                        rule.display &&
                        samePrint(l.name, sourceName) &&
                        button(
                          "補正候補 ・ " + rule.display,
                          () => applyName(rule.display!),
                          false,
                          `suggest-name-${i}`,
                        )}
                      {rule &&
                        !rule.display &&
                        note("表記が同じでも別商品の可能性があります。補完を停止しました。")}
                      {canRemember &&
                        scan &&
                        !l.appliedAt &&
                        l.sourceName &&
                        !samePrint(l.name, sourceName) &&
                        sourceName !== "要入力" &&
                        sourceName.trim() &&
                        edit.shop.trim() &&
                        l.name.trim() &&
                        (l.rememberAt
                          ? button(
                              "購入の確定時に記憶（取り消す）",
                              () => patch({ rememberAt: undefined }),
                              false,
                              `forget-pending-${i}`,
                            )
                          : button(
                              "この店の商品名を覚える",
                              rememberName,
                              false,
                              `remember-name-${i}`,
                            ))}
                      {rule &&
                        button("この補正を解除", () => deleteName(rule), false, `delete-name-${i}`)}
                      <View style={row}>
                        {input(
                          "数量",
                          l.quantity,
                          (s) => patch({ quantity: Number(s) }),
                          `q${i}`,
                          true,
                        )}
                        {input(
                          "1点の容量",
                          l.size,
                          (s) =>
                            patch({
                              size: Number(s),
                              rememberAt: undefined,
                              ...(l.appliedAt
                                ? { name: sourceName, appliedAt: undefined, displayOnly: undefined }
                                : {}),
                            }),
                          `sz${i}`,
                          true,
                        )}
                      </View>
                      <View style={row}>
                        {(["個", "g", "ml"] as const).map((unit) =>
                          button(
                            (l.unit === unit ? "✓ " : "") + unit,
                            () =>
                              patch({
                                unit,
                                rememberAt: undefined,
                                ...(l.appliedAt
                                  ? {
                                      name: sourceName,
                                      appliedAt: undefined,
                                      displayOnly: undefined,
                                    }
                                  : {}),
                              }),
                            l.unit === unit,
                            unit + i,
                          ),
                        )}
                      </View>
                      <View style={row}>
                        {input(
                          "値引前の行合計",
                          l.gross,
                          (s) => patch({ gross: Number(s) }),
                          `gross${i}`,
                          true,
                        )}
                        {input(
                          "値引き",
                          l.discount,
                          (s) => patch({ discount: Number(s) }),
                          `discount${i}`,
                          true,
                        )}
                      </View>
                      {l.tax === "?" && notice("税区分を選んでください")}
                      <View style={row}>
                        {(["内税", "外税"] as const).flatMap((tax) =>
                          (["8", "10"] as const).map((rate) =>
                            button(
                              `${(l.tax === tax && l.rate === rate ? "✓ " : "") + tax + rate}%`,
                              () => patch({ tax, rate }),
                              l.tax === tax && l.rate === rate,
                              tax + rate + i,
                            ),
                          ),
                        )}
                      </View>
                      {button(
                        "明細を外す",
                        () => {
                          if (bad) {
                            warn("無効な入力を直してから外してください");
                            return;
                          }
                          typing({});
                          editPrintedLine(undefined);
                          set({ ...edit, lines: edit.lines.filter((_, n) => n !== i) });
                        },
                        false,
                        `remove${i}`,
                      )}
                    </View>
                  );
                })}
                {button("明細を追加", () => set({ ...edit, lines: [...edit.lines, blank] }))}
                {!bad &&
                  !existing &&
                  scan &&
                  button("訂正を一時保存", () =>
                    guard("保存中…", () => persist({ type: "edit", job: scan.job, review: edit })),
                  )}
                {summary && summary.total === edit.total
                  ? checking
                    ? button(
                        "確認済みにする",
                        () =>
                          guard("照合中…", async () => {
                            try {
                              verified(edit);
                            } catch {
                              warn("日時・店名・金額・税区分を確認してください。");
                              return;
                            }
                            await checking(edit);
                          }),
                        true,
                      )
                    : button("照合して登録", () => finish(scan, edit), true)
                  : notice("合計・税区分を修正すると登録できます")}
              </>
            )
          )}
          {!existing && button("手入力で登録", manual)}
          {!existing &&
            scan &&
            button("原画像と候補を破棄", () =>
              Alert.alert("未確定の記録を削除しますか？", "この端末の画像と候補を削除します。", [
                { text: "戻る" },
                {
                  text: "破棄",
                  onPress: () =>
                    guard("削除中…", async () => {
                      await persist({ type: "discard", job: scan.job });
                    }),
                },
              ]),
            )}
        </>
      )}
    </>
  );
}
