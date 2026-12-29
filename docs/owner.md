# 承認済み家族の更新版 0.5.0

0.4.0 からの更新は [特売比較](owner-offers.md) を参照。既存の DDL は再実行しない。

公開コードでは起動許可も AI 許可も空。既存の家族試用を継続する所有者専用。参加者には継続、記録の保存・消去、AI の処理地域や保持条件、端末に画面ロックがない場合の紛失リスクを改めて説明し、同意を記録する。旧試験の終了処理と自動削除を先に停止できない場合は移行しない。

## 更新前の確認

1. 担当者が既存 Worker のバージョン、固定 origin、D1 ID と復旧点、適用済み 0001〜0006、FamilyStore SQLite のクラス、名前空間 ID と v1 タグ、ユーザー・家族・所属・端末・セッションの件数を非公開で照合。旧アプリで未送信をゼロにし、既存の月計を確認。SQL ダンプやレシートは共有しない。D1 の復旧点には DO は含まれない。
2. 既存 Worker のみ編集可能な担当者が、非公開コピーで承認済みの同じ6項目を approvedPilot() に設定。変更対象は wrangler.pilot.jsonc の main を owner.ts に、database_id を照合済み ID にする。既存の経路のみを明示的に維持し、preview_urls は無効。DB、FAMILY_DB、PILOT_ONLY=1、ACCESS_KEY、GOOGLE_CLIENT_ID、GOOGLE_ANDROID_CLIENT_ID を引き継ぐ。鍵の再生成・変更なし。追加の環境変数は禁止。Google issuer、Web aud、Android azp、DPoP htu、JWT issuer と subject の生成は旧版と共通。通常登録を開けず、既存 pilot の2枠と管理者による照合を維持。家族参加は引き続き招待制。
3. **既存 DB に初期化・全 migration・regular.sql を実行しない。** 0005 再実行はセッション失効につながる。既存テーブルと名前の衝突がないことを確認し、承認後に D1 Edit 担当者が apps/api/luna.sql、次に owner.sql の追加 DDL のみを一度適用。部分失敗時は停止し、適用済み定義と外部キーを確認して前進修正。pilot、members、sessions、DO への書き込みは不要。導入後に件数と外部キー整合、AI 許可と予算が空であることを再確認。
4. まず AI 無効のままバージョンを検証。既存 Android で再接続、取得、架空の手入力・同期を確認。新 APK で上書きし、元の月計・端末復元・端末 OCR・手修正・明細の再取得を照合。旧版の他端末でレシート明細の表示・再編集も検証するまで実データを入れない。自動試験の更新対象は同一の合成用パッケージであり、実機での検証は別に必要。

## APK

Node 26、pnpm 11、JDK 17、Android SDK 36。非公開のクリーンなビルド環境で従来の PREVIEW_APPLICATION_ID、PREVIEW_ORIGIN、PREVIEW_ANDROID_CLIENT、PREVIEW_WEB_CLIENT、PREVIEW_CERT_SHA1、PREVIEW_CERT_SHA256 を照合して bash scripts/build.sh owner。API の秘密値や署名鍵はビルドに渡さない。出力は apps/mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk。jp.kaimemo.preview、code 5、ARM64、カメラと通信のみ、バックアップなし。evidence/owner の SHA-256 と manifest、接続先、同梱モデルを確認。CI の合成ビルドは破棄する。

所有者の隔離署名環境で同一証明書を確認し、APPROVED_UNSIGNED_SHA256 に照合した値を設定。既存の PREVIEW_KEYSTORE、PREVIEW_STORE_PASSWORD と証明書指紋で bash scripts/preview-sign.sh 入力.apk 新規出力.apk を使用。署名後の SHA-256 と証明書を再確認して非公開で配布。旧版を消さず上書きする。署名不一致なら中止。アンインストールやデータ消去で解決しない。

## 通常の AI 設定（今回は無効）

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

試験では owner_trial の stopped を 1 にする。通常設定では luna_policy の期限を過去に変更し、新規予約を止める。送信済み処理の取消や返金は保証できない。OWNER_LUNA_CONFIG を外し、手入力・同期・端末変換を再確認。pilot と owner_luna の許可は別管理。必要なら経路を閉じる。旧版への Worker 切り戻しは DO ライフサイクルとバインドの一致を確認した場合に限る。D1 と DO の内容は戻らず、旧 Worker はレシート付き書き込みを拒否するため、更新後は原則 AI 停止と前進修正を選ぶ。APK も code 2 に下げず、同署名のより大きい code で修正する。途中障害でもテーブル・許可・家族データを一括削除しない。

## 今回の配布範囲と料金上限の根拠

**既定では実 AI は文字・画像とも停止。下記の独立した7日試験だけ例外。** 手入力、端末での日本語 OCR、任意の画像加工、訂正、確定明細の家族同期が更新対象。端末は認証後の家族ごとの有効表示がない限り AI 送信を提示しない。有効表示は権限ではなく、送信時に再検証する。無効のままなら AI 用追加 DDL、秘密設定、予算行は不要。

- [Azure のモデル表](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure) にある GPT-6 Luna の入力最大 922,000 を両方式の安全側の上限に採用。[画像の換算表](https://developers.openai.com/api/docs/guides/images-vision) の GPT-5.6 Luna の係数を転用しない。[Azure の画像ガイド](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/gpt-with-vision) でもこのモデルの換算上限は未確認。文字も UTF-8 のバイト数だけでは Azure 側の指示・スキーマ・内部書式を含む上限を証明できない。[OpenAI の事前計数](https://developers.openai.com/api/docs/guides/token-counting) は Responses 向け。Gateway 経由の Azure Chat Completions への適用は確認できていない。計数のため他社に原文を送らない。
- 最低予約単価でも (922000 × 250 + 4096 × 750) nano USD = $0.233572。日額 $0.05 を $0.183572 超えるため、通常設定では boundsVerified や鍵があっても owner-bound.ts の独立検査で予約・送信できない。試験では上限の模擬値のみを差し替える。将来、方式別の上限根拠をレビューするまで解除しない。
- owner の AI 専用に provider 25秒、D1 完了期限30秒、Android 読取り33秒、通信全体35秒。予約には許可・セッション・予算の残り30秒超が必要。応答時にも権限を再検証。従来の API と合成プローブの期限は維持。これらは経過時間で、CPU 制限は別。タイムアウトしても課金済みの可能性がある。

## 7日間限定の本番試験

通常の owner-v1、2件限定の合成プローブと混ぜない。公開承認は引き続き空。通常の家族データとログインは AI 設定に依存しない。旧アプリから更新する場合も、まず AI 無効のまま動作を確認する。

1. 管理者は [Azure の料金表](https://azure.microsoft.com/en-us/pricing/details/cognitive-services/openai-service/) と [提供地域](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability) を実際の契約と照合。今回の対象は従量の Global Standard のみ。比較対象の Data Zone も含む高い方の単価を使う。Luna の長文入力・読取・30分書込・出力の確認基準はそれぞれ 200/20/250/750 と 240/24/300/900 nano USD/token。全入力を最大300、推論を含む全出力を900で予約・精算する。[分類資料](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/provisioned-throughput-sizing) は分類の参照に限る。通常入力と読取・書込が重複課金されないことも確認。12時間キャッシュ、別 SKU、単価超過、追加の従量料金、分類や処理地域の不明点があれば開始しない。税・為替・個別契約を含む実請求の保証はできない。
2. [Azure のキャッシュ仕様](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/prompt-caching) では暗黙キャッシュは Gateway の skip-cache、store=false と別。試験の Chat には prompt_cache_options.mode=explicit のみを指定し、breakpoint と TTL 指定なし。12時間指定を禁止。別担当の Gateway 直通の合成 PNG 試験では固定日付 API と BYOK で HTTP 200、厳密な構造化結果、cache read/write 0 を確認。入力854トークンは通常の閾値1,024未満なので、長文での抑止は未実証。実 Worker 経由の動作、保持、実請求は未確認。初回は別途承認した合成データだけで受理・利用量・課金分類・Worker CPU を確認し、確認前に実レシートを扱わない。拒否時にオプションを外して再送しない。キャッシュ割引・無保持を前提にしない。
3. Worker Secret の OWNER_LUNA_CONFIG は上の JSON から次の値を置換・追加する。sku は照合した global-standard に固定。verifiedAt と expires は固定した開始・終了の Unix 秒で差は最大604800秒。boundsVerified は 922,000 の公式最大値に対する確認。ratesVerified は手順1の再確認が条件。Gateway の日額 $0.05 とログ・キャッシュ無効設定を維持。AIG_RUN_TOKEN 以外の認証情報は追加しない。

```json
{
  "purpose":"owner-trial-v1","sku":"global-standard","ratesVerified":true,
  "gatewayDayNanoUsd":50000000,"text":922000,"image":922000,
  "inputNanoUsd":300,"outputNanoUsd":900
}
```

4. D1 に luna.sql と owner.sql の追加定義を照合し、owner_luna には承認済み本人と家族だけを期限付き登録。通常用の luna_policy と owner_limits は空のまま。最後に owner_trial の単一行へ id=1、starts=verifiedAt、expires=同じ終了秒、stopped=0 を設定する。自動延長・再作成・台帳リセットを行わない。停止は stopped=1。アプリは再接続時にサーバーで許可された家族にのみ試験の期限を表示。処理中・停止時には端末 OCR と手入力で継続できる。
5. 1回の保留額は 922000 × 300 + 4096 × 900 = 280286400 nano USD（$0.2802864）。JST と UTC の両方で、全日 $0.005 を直接試験分の余白として先に確保。D1 台帳上の当日累計が $0.045 未満（余白込み $0.05 未満）のときだけ次の1件を予約するため、最大でも $0.3302864 未満。余白込みで各日 $0.35（台帳では $0.345）を別途検査し、各日境界の前後120秒は停止。Gateway の集計が遅れても D1 で先に判定する。上限は全参加者が共有し、どの個人・家族・端末にもこれを超える別枠はない。過去分に合成互換試験1回の最大保留額を加えた $2.2229376 を控除した $2.7770624 を全期間・全月合算の限度とする。7日間が8暦日にかかってもこの上限を維持する。別経路での追加利用を禁止し、既利用見積に不足があれば開始しない。
6. 全体で同時1件、60秒12件以内、両暦日とも50画像・20 MB 以内。予約中は次の1枚を受け付けない。失敗・使用量不整合・処理中失効・タイムアウト・中断時は全額を維持し、日付をまたいでも held または uncertain がある限り全試験を停止する。確認担当者がプロバイダーの使用量を照合するまで再送しない。期限切れや予約停止でも、確定済みのデータを削除しない。
