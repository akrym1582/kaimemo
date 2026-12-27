# 家族2台の接続プレビュー準備

この段階では外部接続を許可しない。オフラインデモは jp.kaimemo.demo。接続試験専用 ID を jp.kaimemo.preview に固定し、公開版の ID は別途決める。

## 最初の承認範囲案（未承認）

今は本人の設定作業は不要。初回は家族2人のログイン、QR、架空の手入力とリスト同期、失効まで。画像取込は別の判断とする。

- [ ] 本人が参加者2人、同意、保管地域・期間、終了時の削除、利用サービスごとの上限と停止担当を承認。Google の識別子も個人情報。クラウド料金は未見積もり。無料枠は費用保証にならない。合意した上限を守れなければ開始しない。
- [ ] 署名担当が専用鍵を生成して暗号化バックアップを別保管。保護された GitHub Environment の承認者を限定し、信頼済み main の独立した署名ジョブだけで使う。鍵とパスワードはコミット、ログ、成果物に含めない。同じ鍵で versionCode を増やす。
- [ ] Google 管理者が専用プロジェクトの同意画面、Android（上記 ID と証明書 SHA-1）、Web（audience）の OAuth クライアントを設定。秘密鍵をアプリに入れない。[Testing の例外](https://support.google.com/cloud/answer/15549945?hl=en)があるのでテストユーザー一覧をアクセス制御に使わない。Personal は作成者1人用。
- [ ] Cloudflare 管理者が隔離アカウントの Workers Scripts と D1 の編集だけを初回担当に許可。[初回構築の確認](manual-pilot.md#初回構築の確認)に沿って専用 Worker、D1、家族別 DO SQLite、固定 HTTPS ホスト、ACCESS_KEY を用意。日常のビルドに管理権限は不要。R2・Queues・AI の権限、契約、鍵は不要。
- [ ] 参加者の本人確認後に管理者が検証済み Google の issuer と sub を安全な経路で照合し、D1 の pilot の枠1、2に個別登録。[管理者による登録手順](manual-pilot.md)に従う。端末からの直接申請と管理者の対面照合を使い、実 Google での動作は未検証。メールや自己申告の sub から自動登録しない。識別子、ハッシュ、トークンを PR やログに出さない。

## 手入力用の独立試験

`pnpm test:manual` はローカル限定の wrangler.manual.jsonc と manual.ts で空の D1 と DO を起動。合成発行者のみ。履歴見本、画像ジョブ、R2、Queues、AI、cron は使わない。通常の API 試験とは順番に実行する。[手入力版](manual-pilot.md)は Android のローカル試験と外部向けの閉じたテンプレートを分離する。実ホストと実機は未検証。

Google の署名と issuer を検証し、2通りの正規表記を https://accounts.google.com に統一する。subject_tag は UTF-8 の `google:` と sub を連結した SHA-256 の base64url。匿名情報ではない。単一の Web aud と Android azp、nonce、期限、DPoP 端末鍵を照合。実機で azp がこの形式になるか要検証。欠落や相違時は拒否。D1 の同一バッチの各 INSERT を参加許可で制限し、拒否時は users、devices、sessions を作らない。短期の再送防止記録は別。通常の複数家族テストだけ合成5枠を使用。

移行 0005 は既存の全セッションを失効させる。参加許可の削除でも該当セッションを失効し、以後の認可と更新を拒否する。再登録だけでは旧セッションは復活しない。家族所属の解除・データ消去は別操作。許可済みの処理の巻き戻しや通信断中の端末の即時消去はできない。

## 実機チェック（未実施）

1. ロックなしの端末を含む2台で署名と SHA-256 を照合。別々の Google アカウントでログインし、QR 招待は1回だけ成功することを確認。
2. A が1,200円、B が機内モードで800円を入力。再起動・再接続後に両方2,000円。再送・キャッシュ消去後も同額。リストも確認。
3. 3人目の拒否、除名・遠隔失効後に送受信できず再認可時に鍵と DB が消えることを確認。
4. 未ロック端末は第三者も操作でき、通信断中の遠隔失効は即時反映できない。紛失時は別端末から失効。独自 PIN は未決。

## 実装担当者の開通条件

現在は設定を検査するところまで。環境変数を埋めても preview のビルドは失敗する。接続実装のレビューを別途通す。デモ APK、e2e、dev の認証情報・証明書を使い回さない。

| 項目 | 開通前の確認 |
|---|---|
| 公開設定 | PREVIEW_APPLICATION_ID、PREVIEW_ORIGIN、PREVIEW_ANDROID_CLIENT、PREVIEW_WEB_CLIENT、PREVIEW_CERT_SHA1、PREVIEW_CERT_SHA256。指紋は大文字の連続16進数。apksigner verify --print-certs の実測値と照合し、署名違いで停止する。 |
| 認証 | Web クライアントを Android の serverClientId と Worker の GOOGLE_CLIENT_ID に指定。Android クライアントはパッケージと署名に対応。Google 公開鍵、iss、aud、nonce、有効期限、端末の鍵束縛を検証。API、DPoP htu、JWT の origin を単一の本人確認済み HTTPS ホストに固定する。ローカル CA、LOCAL_TEST_JWK、AI_*、合成履歴ルートを除去。 |
| Cloudflare | 専用 Worker と D1 は同名の kaimemo。DB → kaimemo、FAMILY_DB → FamilyStore。画像段階のみ MASKED → kaimemo-preview-masked、TASKS → kaimemo-preview-jobs と失敗用 kaimemo-preview-dlq。公開 R2・任意 URL は無効。ACCESS_KEY と将来の AI 鍵は Worker Secret にのみ保存。 |

`node scripts/check-preview.mjs approved.json mobile.json worker.json` は別管理の承認記録（package、origin、android、web、sha1、sha256）、公開設定（上記6変数と EXPO_PUBLIC_MODE=preview）、Worker の公開値（origin、GOOGLE_CLIENT_ID、GOOGLE_ANDROID_CLIENT_ID）を厳密に照合。承認記録の真正性確認と保護は運用側の責任。実ホストへの切替には非公開の承認記録が必要。公開コードの approvedPilot() は常に null。

`bash scripts/test-preview-sign.sh` は Build Tools 36.0.0 と一時鍵で2個の空の APK を検査する。署名部品 scripts/preview-sign.sh は引数に承認済み未署名 APK と新規出力パス、環境にリポジトリ外の PREVIEW_KEYSTORE（別名 family-preview）、PREVIEW_STORE_PASSWORD、上記指紋、別管理の APPROVED_UNSIGNED_SHA256（小文字）を要求。実鍵は未発行。設定検査、署名前のビルド内容の審査、署名処理をつなぐ保護ジョブも未作成。

## Expo 55 のバンドル検査

依存のインストール後、ルートで `pnpm test:embed` を実行する。Git 管理対象のソースから一時コピーを作り、架空の値だけで Android の `expo export:embed` を実行する。6項目とローカル発行者 URL の不在を確認し、コピーとバンドルは削除する。公開版の承認記録は null のまま。実署名や外部接続は試験しない。

Expo 55 は Metro 起動時に `withMetroMultiPlatformAsync` で `EXPO_PUBLIC_PROJECT_ROOT` を設定し、`exportEmbedBundleAndAssetsAsync` でアプリ設定を再読込する。初回にこの値が存在すれば拒否する。再読込では同じプロセスの `export:embed` に限り、アプリのディレクトリと完全一致するパス、初回と同じ6項目を要求する。毎回 `app.config.js` で独立した承認記録と照合する。別コマンドや外部の設定ファイルでは例外を認めない。

## 画像段階だけの追加承認

[R2 の開始手続き](https://developers.cloudflare.com/r2/get-started/)には checkout が必要で、[無料枠超過分](https://developers.cloudflare.com/r2/pricing/)は従量課金。本人が別途承認した場合に限り管理者が R2 と Queues の編集権限を追加し、非公開バケット、失敗キュー、削除処理と停止手順を確認する。未信頼 PDF の別プロセス隔離、個人情報保護、マスキングの保証がそろうまで実データ禁止。合成レシートの撮影と修正、チラシ共有と失敗ページの再試行も実機で再確認する。

## AI 接続準備

apps/api/preview-provider.ts は 通信先を持たないメモリ内の評価用アダプター。実接続の準備は [Cloudflare AI Gateway](luna.md) を参照。Worker に登録しない。テストでは応答をメモリ内で生成し、実通信・鍵は使わない。既存の試験用プロバイダーはそのままローカルに限定する。

- 端末の許可リストと送信前確認の後、サーバーでも許可行だけに制限。画像・OCR 原文全体・会員番号・カード情報・家族 ID は含めない。自由文の指示を拒否し、ツールを渡さない。構造化出力と Zod の両方を使い、未完了、拒否、余計なフィールド、根拠にない金額・店名を拒否。現段階では辞書の解析と一致する結果だけを受理するため、未知商品への補完能力は未検証。
- 実接続にはモデル・価格・構造化出力の対応確認、データ保持契約、同意撤回、マスキング漏れ試験、送信先固定・リダイレクト禁止、時間・サイズ制限が必要。store=false だけでは保持ゼロを保証しない。
- `pnpm test:security` では合成キューの試行ごとに D1 で当月（日本時間）の全体・家族の金額と回数を単一 INSERT で予約する。仮の全体月500円、家族月20試行、1試行25円相当は試験値で、見積もりや課金制限の保証ではない。設定なし・無効・枠不足で停止。停止は進行中の外部処理の取り消しを保証しない。
- 送信前に失敗したと確定する場合だけ再試行。応答不明やタイムアウトでは予約を保持し、同一世代の再送を抑止。削除でも返金せず、仮名化した試行記録（世代、家族タグ、試行、金額、状態、文字数、時間等）は90日経過後の定期処理で消す。保存方針は承認前。
- 実プロバイダーとの結合、トークン実費照合、税・為替・再試行を含む最大費用の評価、監視と停止運用は未実装。実通信は引き続き禁止。
