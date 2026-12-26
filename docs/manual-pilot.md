# 家族2人の手入力試験

**今はローカル合成試験だけ。** 既配布のオフラインデモと別アプリ。本人の事前承認が必要な項目は[家族プレビュー](family-preview.md)を参照。

| 用途 | Android | Worker | 認証・接続先 |
|---|---|---|---|
| ローカル試験 | jp.kaimemo.manual | wrangler.manual.jsonc | 架空 B、テスト CA、HTTPS 127.0.0.1 の 8787 と 8788 だけ |
| 承認後の非公開試験案 | jp.kaimemo.preview | wrangler.pilot.jsonc | Google、システム CA、承認した workers.dev の単一ホストの HTTPS 443 だけ |

両方ともホーム、家計簿、買い物の3タブ。管理者は家族作成後に招待 QR とコードを表示。もう1人はログインして43文字のコードを入力し、参加先を確認する。招待は10分、1回限り。秘密として扱い、画像やログに残さない。アプリに QR 読取、撮影、画像選択、PDF 共有はない。OS ロックは求めない。紛失時は別端末で失効し、通信再開までは手元の記録が見られ得る点を試用者に伝える。

## ローカル再現

1. Node 26、pnpm 11 でインストール後、ルートから `pnpm test`、`pnpm test:manual`、`pnpm test:pilot` を順に実行。最後は Worker のバンドルとバインディング確認だけ。テスト用 D1 の作成・移行は Wrangler local。クラウド不要。
2. Android 環境は [Actions](../.github/workflows/android.yml) と同じ API 35 x86_64、ja-JP、adb root 可能な使い捨て AOSP。ルートで `bash scripts/build.sh manual`、続いて `bash scripts/e2e.sh manual`。途中で CA を更新しない。APK の権限・受信フィルターと画面、JUnit を evidence/manual に保存する。
3. Android の B が家族を作成。別鍵の合成クライアント A が招待を受けて1,200円を再送。B は切断中に800円を保存し、再起動後は再認可まで非表示。復帰後の2,000円と買い物リストを A からも確認。B の別端末相当から失効して暗号化 DB 消去を確認。Android 実機2台や招待コードの手入力は別途確認する。

## 承認後だけ行う非公開作業

1. 本人と管理者が試験期間、参加者、OAuth 同意、保存期限、削除、費用上限と停止条件を承認。署名担当が安定鍵を別保管し、Google 管理者が専用 Android/Web クライアントを設定。専用署名の実機検証で Web aud と Android azp を確認するまで開通しない。欠落時に検査を緩めない。
2. 承認済みの公開値を独立して保護し、[3ファイルの照合](family-preview.md)を実施。非公開ビルド専用の packages/contracts/approval.ts の approvedPilot() に同じ6項目だけを設定して双方を同一ソースから再ビルドする。公開版は null 固定で環境変数だけでは開かない。テスト証明書やローカル発行者を混ぜない。
3. Cloudflare 管理者が隔離した Worker、D1、SQLite DO を用意。非公開の設定コピーでゼロの DB ID を差し替え、PILOT_ONLY=1 を保持し GOOGLE_CLIENT_ID と GOOGLE_ANDROID_CLIENT_ID を設定。ACCESS_KEY は独立した高エントロピーの Worker Secret。R2、Queues、AI、ローカル試験変数は禁止。D1 の移行先と DO 初回移行を照合する。0005 は既存セッションを失効する。テンプレートは workers_dev と preview_urls を無効化している。対象ホストを照合し、アクセス制限と停止手順を確認後に限り担当者が試験ホストを有効化する。配備ジョブは用意していない。
4. 保護されたビルド担当は信頼済み SHA の全試験を確認。署名鍵を渡さず公開設定だけで `bash scripts/build.sh preview`。未署名 ARM64 APK の manifest、証明書混入、バンドル、SHA-256 を独立に確認する。署名担当が別の承認付き隔離環境で検証済みの `bash scripts/preview-sign.sh unsigned.apk signed.apk` を使用。必要変数は[署名手順](family-preview.md)を参照。署名鍵を PR やビルドに渡さない。署名後に apksigner と SHA-256 を照合。公開配布しない。
5. 下記登録後、2台でログイン、招待、手入力、再接続、失効と復旧を再試験。初回は架空の購入だけ。停止は Worker の経路無効化、参加許可削除、端末登録と家族データの消去まで確認する。

## 管理者専用の参加登録

- アプリや Worker に自己登録 API はない。管理者が参加者を別経路で本人確認する。本人申告の sub、メール、Google のテストユーザー一覧に依存しない。信頼済み端末で管理者が発行した使い捨て nonce に対する署名済み ID トークンを取得する。実機の取得手段・安全な受け渡しは未整備。アプリからのトークン書き出しやログ取得は禁止。
- 管理者が信頼する最新の Google 公開鍵セットと事前照合記録を、リポジトリ外の専用保護領域に用意する。参加者が持ち込んだ鍵や記録は使わない。記録は pins（上記6項目）、slot（1か2）、issuer（https://accounts.google.com）、本人確認済み sub、nonce（32バイトの乱数を base64url 化した43文字）、expires（5分以内の Unix 秒）。公開鍵セットの取得と鮮度確認は管理者の責任。
- xtrace とログを無効にし、管理者端末で信頼済みの入力元から標準入力にトークンを渡す。`node scripts/prepare-grant.mjs /private/review.json /private/jwks.json /private/grant.sql` は RS256、issuer、sub、両クライアント、期限と nonce の一致を確認し、有効期限付き INSERT を新規ファイルに作るだけ。DB には接続しない。SQL に含む仮名識別子も個人情報として保護する。
- D1 管理者が試験 DB と枠を再確認し、期限内に一度だけ適用して変更行数が1であることを確認。0件や重複は失敗。上書きしない。期限は登録操作の期限で、参加権の期限ではない。記録、nonce、SQL は再利用せず処分。終了・取消時は対象枠と識別子を照合して pilot 行を削除する。削除トリガーで既存セッションも失効する。別途所属と保管データを削除する。
