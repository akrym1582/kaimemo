# 通常登録と端末の再接続（合成試験のみ）

通常登録は初期無効。現在の配布 APK、手入力試用版の管理者承認・2枠・期限には適用しない。個人の Google アカウントや実データを使わない。

## 試す手順

1. Node 26、pnpm 11 で依存関係を導入後、リポジトリ直下で `bash scripts/regular.sh`。専用の空のローカル D1 に共通移行と `apps/api/regular.sql` を適用する。既存の試用 DB への適用禁止。テストだけが一時設定に `REGULAR_SIGNUP=local-v1` を加える。PILOT_ONLY なし、ローカル合成署名鍵と専用の両クライアント ID が必須。
2. Android CI の接続試験は同じ隔離構成。家計簿 → 家族と端末 → 架空アカウントでログイン。初回は説明を読み同意して続ける。取消なら送信しない。通常の対話ログイン時にも同意を再確認する。署名・issuer・aud・azp・nonce・DPoP 検証後に同意版と日時を記録し、同じ本人には既存のアカウントを使う。家族は空。自分で作成するか、有効な招待 QR の参加先を確認し参加する。
3. 再起動時は端末鍵と SecureStore の更新トークンで自動復元する。家族画面で所属を再取得後、家族を選ぶ。家族は自動選択しない。JWT は10分、通常版のセッション上限は初回ログインから90日。更新ごとに旧トークンを無効化。更新応答の消失後に再利用が検出された場合も再ログインが必要。
4. 通信断での再起動時は未送信記録を暗号化したまま保留し、再接続するまで家族の内容は表示しない。失効をオンラインで検知したら保存鍵・DB を消去する。端末を紛失したら別端末から失効する。画面ロックなしの紛失時は第三者も自動ログインし得る。
5. 家族一覧 → ログアウト。確認後、この端末の未送信記録を含めて消去する。オンラインでは当該セッションを失効。通信断ではサーバー側の終了を保証できないため別端末から失効する。

実環境の通常版は未接続。別の固定 origin、専用の Android 署名・OAuth 設定、専用 Worker と新規 DB・DO、同意文・濫用対策のレビューと実機検証が必要。既存の試用設定を切り替えて公開しない。

## 実機用の別ビルドを有効化する前の合格条件

- 通常版専用の Android パッケージ、署名証明書の指紋、固定 HTTPS origin、同一プロジェクトの異なる Android/Web OAuth クライアントを個別承認する。公開ソースの承認値は空とし、試用版の承認記録を転用しない。
- Worker は通常版専用の入口、別の署名秘密、専用 D1・SQLite DO の名前空間で起動する。承認記録と設定が欠落・不一致の場合や、pilot 設定・合成鍵の混在時は起動を拒否する。通常用 DB と試用用 DB の誤接続を検知し、互いのセッション・招待を拒否する。
- 専用ビルドは端末の Credential Manager と Web client ID、毎回新しい nonce を使う。実署名検証、Android azp、単一 Web aud、承認 origin に対する DPoP を必須にする。合成鍵・ローカル CA・見本データ・テスト用ログインを含めない。手入力と家族選択を初期画面にし、自動復元中に家族記録を表示しない。
- 公開 CI は架空の設定で拒否条件と Expo バンドルを検査し、ローカルの合成認証で同意・重複登録・招待・失効・通信断を検証する。専用の未署名 ARM64 ビルドを検査する。実際の署名・配置・2台での Google 検証は別承認後に行う。

## 通常版の非公開リリース準備

上記の合成環境に加え、通常版専用のビルド経路を用意した。実機版は初期無効。公開リポジトリの承認関数は null のままにし、以下の作業は承認された隔離コピーでのみ実施する。稼働中の試用版は更新しない。

1. 所有者が jp.kaimemo.regular 専用の署名鍵、Android OAuth（パッケージと SHA-1）、同一プロジェクトの Web OAuth を承認する。試用版の鍵・OAuth・接続先を流用しない。署名担当が鍵をオフラインで管理し、ビルド担当には公開指紋のみ渡す。
2. 管理者が専用 Worker kaimemo-regular、専用 D1 kaimemo-regular、SQLite DO RegularStore を承認後に別途準備する。必要なのは対象アカウントの Workers Scripts Edit、D1 Edit。workers.dev の既存サブドメインを利用する場合、独自ドメインや DNS 編集権限は不要。操作権限を対象アカウント・作業時間に限定。料金プランと上限を確認するまで作成・変更しない。
3. apps/api/wrangler.regular.jsonc の DB ID を照合し、公開経路・preview URLs を閉じたまま専用の新規 DB に共通 migrations → regular.sql → regular-release.sql の順で適用する。pilot、enrollment、users、sessions、members、registrations が空であることを確認。管理者が DB 固有の UUID v4 を決め、regular_identity に singleton=1 で1件だけ登録する。既存 DB に対する初期化・コピー・自動リセットは禁止。
4. 専用 Worker の DO migration 後、管理者専用の一時的な非公開 service binding から、同じ namespace の REGULAR_FAMILIES.idFromName("kaimemo-regular-v1").toString() を取得する。これは名前空間の識別用で、家族データの読み書きは不要。公開 HTTP から値を取得する API は設けない。管理者とレビュー担当が DB と DO を独立に照合し、apps/api/regular.ts の approvedResources に databaseMarker と storeProbe を固定する。取得できなければ開通しない。binding は同じスクリプトの RegularStore に限定。
5. packages/contracts/regular.ts の approvedRegular に package、origin、android、web、sha1、sha256 を固定する。origin は https://kaimemo-regular.<承認済みサブドメイン>.workers.dev だけ。Android と Worker の値を独立照合する。approvedPilot は null。Worker だけに REGULAR_SESSION_KEY（32ランダムバイトのパディングなし base64url、試用版と別）を secret として設定。REGULAR_WEB_CLIENT、REGULAR_ANDROID_CLIENT は公開設定。REGULAR_SIGNUP は最後の承認時だけ approved-v1 とする。ENTRY_LIMIT は拠点ごと毎分60 POST の抑制で、課金上限ではない。DB で登録20人、端末ごと有効セッション20件に制限する。無制限公開用ではない。
6. Android 側のビルド担当は REGULAR_APPLICATION_ID、REGULAR_ORIGIN、REGULAR_ANDROID_CLIENT、REGULAR_WEB_CLIENT、REGULAR_CERT_SHA1、REGULAR_CERT_SHA256 を独立の承認記録から渡し、Node 26 と pnpm 11、JDK 17、Android build-tools 36 で `bash scripts/build.sh regular`。署名鍵・Worker secret は渡さない。app-release-unsigned.apk の ABI、manifest、SHA-256 と接続先を確認し、別の承認後に所有者が zipalign と apksigner を実行。証明書の両指紋が一致するまで配布しない。公開 CI は `node scripts/regular-build.mjs --apk` で合成値のみの隔離コピーを破棄し、APK は保存しない。
7. 専用 origin の開通は別承認後。2台で本人同意、招待前の拒否、ワンタイム招待、手入力同期、再起動、失効を確認する。起動時は端末鍵と所属を再確認し、有効な家族が1件なら直接開く。複数なら同じ本人の前回選択が今も有効な場合だけ開く。家族を切替から戻るときは選択画面を維持する。障害時は受付と公開経路を閉じ、DB と DO は保持して調査する。

### 通信先

試用版と通常版はそれぞれ専用の Cloudflare Worker を業務 API の唯一の接続先とする。通常版の許可経路は次のとおり。

- POST /auth/challenge、/auth/google、/auth/refresh、/v1/logout
- GET /v1/me、DELETE /v1/devices/:id
- POST /v1/families、/v1/inspect、/v1/accept
- /v1/families/:id 以下の GET members・registration・changes、PUT registration、POST invite・leave・operations、DELETE members/:user・remove

試用版専用の /enroll は通常版では使用しない。本人確認は Android Credential Manager と Google Play 開発者サービスが Google と通信する。アプリのトークン交換は Worker のみ。署名鍵一覧は Worker が Google から取得する。端末の OS 更新や証明書確認等はアプリの通信制御範囲外。端末から D1・DO・R2・Queues・AI に直接接続しない。HTTP、ユーザー CA、リダイレクト、外部 URL、見本履歴、遠隔素材、解析 SDK は使わない。手入力に限定しレシート・チラシ・AI は無効。今後も OCR は端末内で実行し、別承認後の AI は明示同意済みの最小限のマスク済み文字列を Worker 経由で扱う。既定では画像を送らない。将来の画像解析は別承認・利用者の明示選択と送信前確認が必要で、この版では利用できない。

### 転送防止と Free プランの確認

`local` APK は専用の合成試験用。実機用と同じ OkHttp 設定で HTTPS のみ、リダイレクトと自動再送なし、接続5秒・読み書き12秒・通話全体15秒を指定する。試験では許可された2ポート間で、転送先への直接の到達確認後、GET と POST で 302 と 307 を受ける。転送があれば別 origin の受信件数で失敗する。試験の DPoP ヘッダーと本文は固定文字列で、トークンは使わない。実機版の許可先は専用ホストの443だけ。SDK 内のデバッグ用参照文字列は通信実績を意味しない。

[公式の Rate Limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) の free/paid 例はアプリ利用者の区分。契約中の Workers Free での利用可否は dry-run だけでは判定できない。管理者が対象アカウントの無料枠で利用可能と確認するまで閉鎖する。利用不可なら有料化せず、専用 SQLite DO による時間窓ごとの原子的な受付制限と上限・通信障害時の拒否を別途実装して審査する。制限を外して運用しない。
