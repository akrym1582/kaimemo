# 承認済み家族の更新版 0.4.0

公開コードでは起動許可も AI 許可も空。既存の家族試用を継続する所有者専用。参加者には継続、記録の保存・消去、AI の処理地域や保持条件、端末に画面ロックがない場合の紛失リスクを改めて説明し、同意を記録する。旧試験の終了処理と自動削除を先に停止できない場合は移行しない。

## 更新前の確認

1. 担当者が既存 Worker のバージョン、固定 origin、D1 ID と復旧点、適用済み 0001〜0006、FamilyStore SQLite のクラス、名前空間 ID と v1 タグ、ユーザー・家族・所属・端末・セッションの件数を非公開で照合。旧アプリで未送信をゼロにし、既存の月計を確認。SQL ダンプやレシートは共有しない。D1 の復旧点には DO は含まれない。
2. 既存 Worker のみ編集可能な担当者が、非公開コピーで承認済みの同じ6項目を approvedPilot() に設定。変更対象は wrangler.pilot.jsonc の main を owner.ts に、database_id を照合済み ID にする。既存の経路のみを明示的に維持し、preview_urls は無効。DB、FAMILY_DB、PILOT_ONLY=1、ACCESS_KEY、GOOGLE_CLIENT_ID、GOOGLE_ANDROID_CLIENT_ID を引き継ぐ。鍵の再生成・変更なし。追加の環境変数は禁止。Google issuer、Web aud、Android azp、DPoP htu、JWT issuer と subject の生成は旧版と共通。通常登録を開けず、既存 pilot の2枠と管理者による照合を維持。家族参加は引き続き招待制。
3. **既存 DB に初期化・全 migration・regular.sql を実行しない。** 0005 再実行はセッション失効につながる。既存テーブルと名前の衝突がないことを確認し、承認後に D1 Edit 担当者が apps/api/luna.sql、次に owner.sql の追加 DDL のみを一度適用。部分失敗時は停止し、適用済み定義と外部キーを確認して前進修正。pilot、members、sessions、DO への書き込みは不要。導入後に件数と外部キー整合、AI 許可と予算が空であることを再確認。
4. まず AI 無効のままバージョンを検証。既存 Android で再接続、取得、架空の手入力・同期を確認。新 APK で上書きし、元の月計・端末復元・端末 OCR・手修正・明細の再取得を照合。旧版の他端末でレシート明細の表示・再編集も検証するまで実データを入れない。自動試験の更新対象は同一の合成用パッケージであり、実機での検証は別に必要。

## APK

Node 26、pnpm 11、JDK 17、Android SDK 36。非公開のクリーンなビルド環境で従来の PREVIEW_APPLICATION_ID、PREVIEW_ORIGIN、PREVIEW_ANDROID_CLIENT、PREVIEW_WEB_CLIENT、PREVIEW_CERT_SHA1、PREVIEW_CERT_SHA256 を照合して bash scripts/build.sh owner。API の秘密値や署名鍵はビルドに渡さない。出力は apps/mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk。jp.kaimemo.preview、code 4、ARM64、カメラと通信のみ、バックアップなし。evidence/owner の SHA-256 と manifest、接続先、同梱モデルを確認。CI の合成ビルドは破棄する。

所有者の隔離署名環境で同一証明書を確認し、APPROVED_UNSIGNED_SHA256 に照合した値を設定。既存の PREVIEW_KEYSTORE、PREVIEW_STORE_PASSWORD と証明書指紋で bash scripts/preview-sign.sh 入力.apk 新規出力.apk を使用。署名後の SHA-256 と証明書を再確認して非公開で配布。旧版を消さず上書きする。署名不一致なら中止。アンインストールやデータ消去で解決しない。

## AI の追加許可

- Gateway 管理者は認証必須の kaimemo、Azure default 専用、プロバイダー資格情報必須、モデル制限、本文ログ・キャッシュ・再送・代替・自動補充なし、日額 $0.05 を確認。Worker もリクエスト本文や応答を記録しない。Azure BYOK には Cloudflare ZDR を仮定できず、store=false も保持ゼロを保証しない。処理地域、監視用保持、請求単価を別途確認。
- Worker Secret の AIG_RUN_TOKEN は当該アカウントの AI Gateway Run のみ。Azure キーは Gateway に留める。OWNER_LUNA_CONFIG は次の厳密な JSON。非公開で account と resource、検証・失効 Unix 秒、入力と出力の最高適用単価（1 token 当たり nano USD、キャッシュ割引なし）を置換する。下記は意図的に無効。承認は最大7日で自動延長なし。

```json
{
  "purpose":"owner-v1","gateway":"kaimemo","billing":"azure-byok",
  "account":"","resource":"","deployment":"gpt-6-luna","model":"gpt-6-luna",
  "apiVersion":"2025-04-01-preview","effort":"medium","byok":"default",
  "requireProviderCredentials":true,"privacyReviewed":true,"versionVerified":true,
  "boundsVerified":true,"logging":false,"cache":false,"retries":false,"fallbacks":false,
  "verifiedAt":0,"expires":0,"inputNanoUsd":0,"outputNanoUsd":0,"text":64000,"image":64000
}
```

- 64,000 は予約枠。公式の画像換算上限を示す数ではない。最大100行×60文字、または 320,000 bytes、長辺1280、120万画素までの PNG に、指示、スキーマ、画像 detail high とサービス側の加算分を含めて枠内と確認できるまで boundsVerified を承認しない。応答 usage の事後検査だけでは課金を防げない。予約額は 64000×入力単価＋4096×出力単価（推論込み）。単価の下限 250/750 なら $0.019072。$0.025 以上の予約は拒否。これは請求予測ではない。
- 最後に D1 で本人確認済みの pilot.subject_tag と所属する家族 ID の組だけ owner_luna(actor,family,expires) に期限付きで許可。luna_policy の id=1 に期限、全体と個人の日・月額、日次 bytes と画像件数、owner_limits の id=1 に家族の日・月額、試験開始以来の承認済み総額 lifetime を nano USD で設定。総額は別試験の既使用分を差し引いた承認残額以下で最大 $5。承認なしで増額しない。台帳はリセットしない。全体は JST と UTC の各日 $0.05 以下、月 $1.55 以下。利用者・家族・端末のいずれかに該当する直近60秒の予約が12件なら停止。予約は単一 INSERT、UUID 重複は不受理。完了時だけ usage 精算。失敗・タイムアウト・失効・不明は全額保留し再送しない。別ジョブでの再解析は再課金の可能性がある。
- 実経路は Worker → Gateway → Azure Chat Completions。Responses の Azure BYOK 互換は未検証。実配置後の初回は別承認した架空文字と加工済み小画像各1件だけ。台帳、時間、Workers CPU、メモリ、D1 行読書き、DO、Gateway と Azure の使用量を照合。Free の CPU 10ms は壁時計とは別。ローカルや Gateway 直通の成功は実 Worker の保証にならない。実測上限超過、タイムアウト、予算や保持条件に不明点があれば AI を止める。課金プランへ自動変更しない。

## 停止と復旧

まず luna_policy の期限を過去に変更し、新規予約を止める。送信済み処理の取消や返金は保証できない。OWNER_LUNA_CONFIG を外し、手入力・同期・端末変換を再確認。pilot と owner_luna の許可は別管理。必要なら経路を閉じる。旧版への Worker 切り戻しは DO ライフサイクルとバインドの一致を確認した場合に限る。D1 と DO の内容は戻らず、旧 Worker はレシート付き書き込みを拒否するため、更新後は原則 AI 停止と前進修正を選ぶ。APK も code 2 に下げず、同署名のより大きい code で修正する。途中障害でもテーブル・許可・家族データを一括削除しない。

## 今回の配布範囲と料金上限の根拠

**この版の実 AI は文字・画像とも停止。** 手入力、端末での日本語 OCR、任意の画像加工、訂正、確定明細の家族同期が更新対象。端末は認証後の家族ごとの有効表示がない限り AI 送信を提示しない。有効表示は権限ではなく、送信時に再検証する。無効のままなら AI 用追加 DDL、秘密設定、予算行は不要。

- [Azure のモデル表](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure) にある GPT-6 Luna の入力最大 922,000 を両方式の安全側の上限に採用。[画像の換算表](https://developers.openai.com/api/docs/guides/images-vision) の GPT-5.6 Luna の係数を転用しない。[Azure の画像ガイド](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/gpt-with-vision) でもこのモデルの換算上限は未確認。文字も UTF-8 のバイト数だけでは Azure 側の指示・スキーマ・内部書式を含む上限を証明できない。[OpenAI の事前計数](https://developers.openai.com/api/docs/guides/token-counting) は Responses 向け。Gateway 経由の Azure Chat Completions への適用は確認できていない。計数のため他社に原文を送らない。
- 最低予約単価でも (922000 × 250 + 4096 × 750) nano USD = $0.233572。日額 $0.05 を $0.183572 超えるため、現在は boundsVerified や鍵があっても owner-bound.ts の独立検査で予約・送信できない。試験では上限の模擬値のみを差し替える。将来、方式別の上限根拠をレビューするまで解除しない。
- 代替実証案（未実装、別承認必須）は1日1回、他の利用を止めた専用期間に、承認済み総残額から全コンテキスト分を先取りする方法。Gateway 日額設定は維持するが、集計後の抑止は単発の超過を防げない。最高適用単価で最大の超過を提示し、明示的に承認された場合だけ別の検証手順を設ける。残額不足、同時実行、当日既使用、結果不明なら拒否。通常版の上限は変更しない。
- owner の AI 専用に provider 25秒、D1 完了期限30秒、Android 読取り33秒、通信全体35秒。予約には許可・セッション・予算の残り30秒超が必要。応答時にも権限を再検証。従来の API と合成プローブの期限は維持。これらは経過時間で、CPU 制限は別。タイムアウトしても課金済みの可能性がある。
