# システム設計

[開発資料](README.md) / [セキュリティ要件](security.md)

## 境界と責務

| 層 | 設計 |
| --- | --- |
| Android | Expo Development Build、React Native、TypeScript、Expo Router、NativeWind。カメラ、共有、PDF、ML Kit、Keystore は必要に応じて Kotlin モジュールを使う |
| 画面と通信 | Jotai は選択中の家族・絞り込み・画面状態、SWR は取得・再検証・楽観的更新。Hono RPC と Zod で API 契約を共有 |
| 端末保存 | expo-sqlite + SQLCipher、Drizzle。オフライン用の明細、変更待ちキュー、同期位置をユーザー・家庭別に分離 |
| API | Cloudflare Workers + Hono。認証、家庭の認可、入力検証、利用枠、非同期処理の受付を担当 |
| 共通 D1 | Users、Devices、Sessions、Families、FamilyMembers、Invitations、Subscriptions、AiUsage、SecurityEvents。別の論理領域に公開商品・店舗・共有許諾済み特売 |
| 家庭別 SQLite | 家族 ID ごとに SQLite-backed Durable Object を1つ割り当てる。Receipts、ReceiptItems、Discounts、PrivateFlyers、Offers、ShoppingListItems、Changes、SchemaVersions |
| ファイルと解析 | 非公開 R2、Queues、Workers AI バインディングと Cloudflare AI Gateway（初期無効）。定期処理には Cron Triggers、通知には Expo Notifications を想定 |
| 課金 | 公開前に Google Play と RevenueCat を検討。サーバーで契約状態を検証し、重複イベントは一度だけ適用 |

共通 D1 で所属を検証した後にサーバーが決定した ID を使い、`env.FAMILY_DB.getByName(familyId)` で家庭を選択する。家庭単位の DB は D1 の個別バインディングを増設せず動的に取得できる。家庭をまたぐ SQL JOIN は前提にしない。価格計算の再現用に購入時の名称・容量・金額を明細に残す。

## オフラインと SWR

1. キャッシュキーにユーザー、家族、対象月、検索条件を含める。端末 DB から先に表示し、SWR で更新する。認証情報をキーに含めない。
2. ローカル変更と送信待ち操作を同一トランザクションに保存。操作 ID、対象 ID、基準バージョンを付与する。
3. API は家庭内で操作 ID を重複排除し、変更と連番付き履歴を同時に保存。削除も履歴に残す。同一明細を双方が変更した場合は 409 を返し、差分を選べるようにする。別々に登録した重複レシートは別途確認する。
4. AppState 復帰、NetInfo 再接続、家族からの変更通知で差分を取得し、端末 DB に反映後に SWR の mutate を呼ぶ。通知欠落時も同期できるようにする。履歴期限切れ時は未送信分を保持して再取得する。
5. 家族の変更・退出・ログアウト時は通信と購読を停止。古い応答を破棄し、キャッシュと端末 DB の所属を再確認する。未送信分は別家族に送らない。オフラインのまま権限失効を即時反映することはできない。

## API の初期案

| 操作 | API |
| --- | --- |
| ログイン・更新・端末失効 | POST /auth/challenge、POST /auth/google、POST /auth/refresh、DELETE /sessions/{id} |
| 家族作成・招待・参加 | POST /families、POST /families/{id}/invitations、POST /invitations/accept |
| 家庭単位の参照 | GET /families/{id}/receipts、/summary、/offers、/shopping-list（後三者も同じ家族パス配下） |
| 同期 | POST /families/{id}/operations、GET /families/{id}/changes?after=… |
| 取り込み・進捗・確定 | POST /families/{id}/imports、GET /families/{id}/imports/{jobId}、POST /families/{id}/imports/{jobId}/confirm |

## 解析とコスト

- 端末側で画像補正、PDF のページ分割、文字抽出を行う。レシートの自動取込は、許可した OCR 行を利用者が確認後、サーバー AI と店別ルールで補完する。原文・画像は端末に残す。複雑なチラシは画像解析も選択できる。
- 取り込みは「受付 → 解析中 → 要確認 → 確定」。失敗・取消も記録する。ジョブ ID とページ・処理版で冪等化し、再試行のたびに実費とユーザー利用枠を区別して記録する。
- AI 呼び出し前に家庭の利用枠を原子的に予約する。外部呼び出し、D1、R2、家庭 DB 間は単一トランザクションにできないため、中断後の照合・再開と未使用枠の解放を用意する。
- モデル別の料金、処理時間、修正率、商品と価格の一致率を合成データで測る。重複排除は原則家庭内。個別の購入履歴や画像を他家庭の学習・検索対象にしない。
- 家庭 DB の移行はバージョン順に再実行可能にし、旧版からの移行、失敗時の再開、復元をテストする。全家庭の一括移行は段階実行する。
