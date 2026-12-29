# 家族2人の手入力試験

> 既存環境を継続利用する場合は [所有者向け更新](owner.md) を先に確認。以下の初期化・鍵作成・終了時消去は実行しない。

**今はローカル合成試験だけ。** 既配布のオフラインデモと別アプリ。本人の事前承認が必要な項目は[家族プレビュー](family-preview.md)を参照。

| 用途 | Android | Worker | 認証・接続先 |
|---|---|---|---|
| ローカル試験 | jp.kaimemo.manual | wrangler.manual.jsonc | 架空 B、テスト CA、HTTPS 127.0.0.1 の 8787 と 8788 だけ |
| 承認後の非公開試験案 | jp.kaimemo.preview | wrangler.pilot.jsonc | Google、システム CA、承認した workers.dev の単一ホストの HTTPS 443 だけ |

両方ともホーム、家計簿、買い物の3タブ。管理者は家族作成後に招待 QR とコードを表示。もう1人はログインして43文字のコードを入力し、参加先を確認する。招待は10分、1回限り。秘密として扱い、画像やログに残さない。アプリに QR 読取、撮影、画像選択、PDF 共有はない。OS ロックは求めない。紛失時は別端末で失効し、通信再開までは手元の記録が見られ得る点を試用者に伝える。

## ローカル再現

1. Node 26、pnpm 11 でインストール後、ルートから `pnpm test`、`pnpm test:manual`、`pnpm test:pilot` を順に実行。最後は公開設定の検査と Worker の dry-run。テスト用 D1 の作成・移行は Wrangler local。クラウド不要。
2. Android 環境は [Actions](../.github/workflows/android.yml) と同じ API 35 x86_64、ja-JP、adb root 可能な使い捨て AOSP。ルートで `bash scripts/build.sh manual`、続いて `bash scripts/e2e.sh manual`。途中で CA を更新しない。APK の権限・受信フィルターと画面、JUnit を evidence/manual に保存する。
3. Android の B が家族を作成。別鍵の合成クライアント A が招待を受けて1,200円を再送。B は切断中に800円を保存し、再起動後は再認可まで非表示。復帰後の2,000円と買い物リストを A からも確認。B の別端末相当から失効して暗号化 DB 消去を確認。Android 実機2台や招待コードの手入力は別途確認する。

## 初回構築の確認

### 手元で検査する（クラウド操作なし）

秘密情報や .env のない作業コピーで、依存関係の導入後にリポジトリのルートから実行する。

```sh
node scripts/check-pilot.mjs
WRANGLER_SEND_METRICS=false pnpm test:pilot
```

最初の検査は公開コードの `approvedPilot() === null` と公開テンプレートの全項目を照合する。DB ID はゼロ、`workers_dev` と `preview_urls` は false。ルート、秘密値、OAuth 設定、R2、Queues、AI など追加の設定があれば停止する。2行目は同じ検査後に Wrangler の dry-run を行う。表示は `DB (kaimemo)`、`FAMILY_DB (FamilyStore)`、`PILOT_ONLY ("1")` だけで、最後に `--dry-run: exiting now.` を確認する。バンドルサイズの表示は配備成功を意味しない。実際のアカウント、権限、料金、既存の公開経路は検査できない。

### 非公開の初期構築（所有者が作成と費用条件を承認した後だけ）

1. 所有者が対象アカウント、保存地域、費用の上限と停止担当を決める。既存 Worker の非公開でのコード置換、空の D1 の初期化、SQLite 版の Durable Object（DO）クラス `FamilyStore` の新規追加の3点を明示承認したことを確認する。アカウントの workers.dev サブドメインは所有者が管理する。ここでは試験用 URL を有効にしない。管理者は所有者が用意した Worker と D1 がどちらも `kaimemo` であることを確認する。同名でも別のアカウントや用途なら中止する。再作成しない。
2. D1 のコンソールで `SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%';` を実行し、利用者のテーブルや移行履歴がないことを確認する。Worker の既存コード、バインディング、公開経路も確認し、使用中や用途不明なら変更しない。管理者専用の非公開作業コピーで `apps/api/wrangler.pilot.jsonc` のゼロの ID だけを確認した D1 の ID に変更する。名前と ID の両方を管理画面と照合する。変更したファイルはコミットしない。公開テンプレート用の検査はこのコピーでは意図的に失敗する。
3. 管理者は非公開コピーの `apps/api` で `pnpm exec wrangler d1 migrations apply DB --config wrangler.pilot.jsonc --remote` の対象を確認して適用する。所有者が初期化を承認した空の専用 DB に限る。0001～0006 の適用後に対象 D1 のコンソールで次の読み取りを実行し、5列すべてが 0 であることを確認する。エラーや既存行があれば削除せず中止する。

   ```sql
   SELECT (SELECT count(*) FROM pilot) AS grants, (SELECT count(*) FROM enrollment) AS pending, (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM devices) AS devices, (SELECT count(*) FROM sessions) AS sessions;
   ```

4. 既存 Worker のバージョンは監査記録として控える。上記3点の承認と非公開状態を再確認してから、同じディレクトリで `pnpm exec wrangler deploy --config wrangler.pilot.jsonc` を管理者が手動実行する。初回の移行タグ `v1` の `new_sqlite_classes` で SQLite 版の DO クラス `FamilyStore` が登録される。家族別の実体は利用時に作られる。D1 に家族ごとの DB を手作業で作る必要はない。
5. Workers & Pages で対象 Worker のバインディングを開き、`DB` の名前・ID と `FAMILY_DB → FamilyStore` を再確認する。DO のクラスと SQLite の移行記録も照合する。ドメインとルートで workers.dev・プレビュー URL が無効、独自ドメインとルートが空であることを確認する。秘密情報・参加者を登録せず、ここで停止する。

### 各操作の直後と途中で失敗した場合

- 成功、失敗、タイムアウトのどの場合も、次の操作前に手順5の公開経路を再確認する。Git 連携で別のビルドや配置が動いていないかも確認する。経路が開いている場合や状態不明の場合は中断し、所有者に連絡して閉鎖を確認する。
- 時刻、対象コミット、D1 の名前・適用済み移行番号・各件数、Worker の稼働バージョン・バインディング・各経路の状態、DO のクラス・SQLite 移行状況を管理者の非公開記録に残し、確認済みの事実と未確認事項を分けて報告する。途中で未作成のテーブルは「未作成」とし、0件とみなさない。
- [Cloudflare のロールバック制限](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/#bindings)により、DO クラスの追加などの変更をまたいで旧版に戻せない場合がある。Worker を戻しても D1 は復元されない。自動での再実行、初期化、削除、ロールバックは禁止。途中まで反映された D1 と DO のクラス・名前空間・移行履歴を保持し、実際の状態に合わせた修正をレビューして承認後に適用する。

## 接続試験を別途承認した後だけ行う作業

1. 本人と管理者が試験期間、参加者、OAuth 同意、保存期限、削除、費用上限と停止条件を承認。署名担当が安定鍵を別保管し、Google 管理者が専用 Android/Web クライアントを設定。専用署名の実機検証で Web aud と Android azp を確認するまで開通しない。欠落時に検査を緩めない。
2. 接続先は `https://kaimemo.<所有者のサブドメイン>.workers.dev` の形式に限る。実際のホスト名と Google の ID は公開リポジトリに書かず、承認済みの完全な URL と両クライアント ID を独立して保護し、[3ファイルの照合](family-preview.md)を実施。非公開ビルド専用の packages/contracts/approval.ts の approvedPilot() に同じ6項目だけを設定して双方を同一ソースから再ビルドする。公開版は null 固定で環境変数だけでは開かない。テスト証明書やローカル発行者を混ぜない。
3. 管理者は上記の非公開構成を再確認し、PILOT_ONLY=1 を保持し GOOGLE_CLIENT_ID と GOOGLE_ANDROID_CLIENT_ID を設定。ACCESS_KEY は独立した高エントロピーの Worker Secret。R2、Queues、AI、ローカル試験変数は禁止。D1 の移行先と DO 初回移行を照合する。0005 は既存セッションを失効する。テンプレートは workers_dev と preview_urls を無効化している。対象ホストを照合し、アクセス制限と停止手順を確認後に限り担当者が試験ホストを有効化する。配備ジョブは用意していない。
4. 保護されたビルド担当は信頼済み SHA の全試験を確認。署名鍵を渡さず公開設定だけで `bash scripts/build.sh preview`。未署名 ARM64 APK の manifest、証明書混入、バンドル、SHA-256 を独立に確認する。署名担当が別の承認付き隔離環境で検証済みの `bash scripts/preview-sign.sh unsigned.apk signed.apk` を使用。必要変数は[署名手順](family-preview.md)を参照。署名鍵を PR やビルドに渡さない。署名後に apksigner と SHA-256 を照合。公開配布しない。
5. 下記登録後、2台でログイン、招待、手入力、再接続、失効と復旧を再試験。初回は架空の購入だけ。停止は Worker の経路無効化、参加許可削除、端末登録と家族データの消去まで確認する。

## 所有者の署名と OAuth（承認後のみ）

1. 所有者のオフライン端末で暗号化領域に専用ディレクトリを作り、所有者以外の権限を外す。JDK 17 の例。パスワードは対話入力し記録・履歴に残さない。以下は初回だけ。

   ```sh
   umask 077
   keytool -genkeypair -storetype PKCS12 -keystore /private/family.p12 -alias family-preview -keyalg RSA -keysize 3072 -validity 10000
   keytool -list -v -keystore /private/family.p12 -alias family-preview
   ```

2. 暗号化バックアップの復元を検証。パスワードは別保管。証明書の SHA-1 と SHA-256 はコロンなし大文字で承認記録と照合。所有者が未署名 APK のハッシュを独立確認し、上の署名手順をオフラインで実行。鍵を Codex や GitHub に送らない。更新には同じ鍵と増加した versionCode が必要。
3. Google Auth Platform の専用プロジェクトで Branding、Audience（External、Testing）、Data Access を確認。本人確認用の最小範囲だけにし、対象者を指定。Clients で Android を作成し jp.kaimemo.preview と所有者証明書の SHA-1 を登録。同プロジェクトで Web application を作成。Credential Manager の server client ID と Worker の GOOGLE_CLIENT_ID は Web ID、GOOGLE_ANDROID_CLIENT_ID は Android ID。Web secret は不要。ID、証明書、ホストを承認記録に固定。Testing の名簿は参加許可にならない。
4. 実機の初回検証では参加許可を空に保ち、本人の明示承認下で隔離した試験先と署名済み APK だけを使用。申請の成功で署名・単一 Web aud・Android azp 等の一致を確認後、まず申請を破棄。失敗時は開通させず設定を再確認。生トークンの抽出、デバッグログ、検査の省略は禁止。

## 管理者専用の参加登録

移行 0006 を適用する。管理者は D1 を直接操作し、アプリには管理権限を渡さない。以下の SQL 生成コマンド自体は DB に接続しない。ログ・画面録画・リクエスト本文の収集を無効にし、記録と SQL はリポジトリ外の所有者専用領域で扱う。

1. 対面で参加者を本人確認し、管理者が空き枠（1 または 2）を指定。例として `node scripts/prepare-grant.mjs open 1 /private/open.sql` を実行。試験先 D1 を照合して SQL を一度だけ適用する。受付は同時に1人、最長5分。終了まで管理者が立ち会う。
2. 本人が署名済み端末の「初めての方」で「参加を申請する」を押し、本人の Google アカウントを選ぶ。端末鍵に束縛した申請専用 nonce を使い、ID トークンを直接 HTTPS で送る。Worker は通常ログインと同じ検証をした後、最初の1件だけを受理。保留行は Google の正規化済み識別子のハッシュと照合番号を保持し、期限は受付終了とトークン期限の早い方。画面の照合番号と照合期限を管理者と確認する。まだログイン不可。承認後に「Google でログイン」で同じアカウントを選ぶ。「保存した端末で再接続」はこの端末でログイン済みの場合に使う。ログインエラーだけで承認状態は判定できない。トークンや生の sub を取り出したり送ってもらったりしない。
3. 管理者が `SELECT slot,window_id,subject_tag,receipt,expires FROM enrollment WHERE subject_tag IS NOT NULL AND expires>unixepoch();` で1件を確認。本人の操作を見届け、その端末の照合番号32桁すべてを空白を除いて receipt と比較。照合番号は承認権限を持たない。メールや送られた画像だけで承認しない。第三者が受付を先取りするとその回は利用できない。番号不一致・画面消失・中断時は対象 window_id を再確認し `DELETE FROM enrollment WHERE window_id='<対象の32桁>';` で破棄してやり直す。
4. 一致し同意した場合だけ、取得した5列の単一 JSON オブジェクト（slot と expires は整数）に `"consent":"verified-in-person"` を追加。`node scripts/prepare-grant.mjs approve /private/review.json /private/grant.sql` の結果を照合して同じ D1 に一度だけ適用。全列一致・期限内の INSERT が1件成功し、同一トランザクションで保留行が消えたことを確認。0件・エラー時は承認と扱わない。管理者が古い申請を再適用しても復活しない。期限切れ行は次の受付や申請開始時に掃除されるが、管理者も終了時に削除確認し保護領域の作業記録を処分する。
5. 承認を本人に伝え、同じアカウントで改めてログイン。2人目は別枠で繰り返す。参加許可は取り消すまで有効。終了時は枠と subject_tag を照合して pilot の対象行を削除し、セッション失効を確認。所属・保管データの削除も別途実施する。

ローカルでは Maestro が合成 B の申請と承認前の拒否を確認し、テスト専用 D1 で B と一致する行のみ承認する。対面照合、Google 選択画面、所有者の署名、実機2台は別の試験。
