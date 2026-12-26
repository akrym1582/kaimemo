# kaimemo の Codex Cloud 環境

[開発資料](README.md) / [公式の環境作成ガイド](https://learn.chatgpt.com/docs/environments/cloud-environments)

## 作成済みの環境を使う

Codex Cloud で **kaimemo** を選択する。以下は既存環境の確認・更新用。タスク開始時に対象リポジトリ、作業ブランチ、対象コミット、ツールの版を確認する。Android エミュレーターは GitHub Actions 側で動かす。

```text
環境名は kaimemo。対象は akrym1582/kaimemo のみ。
Linux 上で Node.js 26 系、pnpm 11 系、Git を準備してください。
Node.js はルートの .nvmrc に合わせ、pnpm は packageManager の指定があればそれを使用してください。
リポジトリのルートでバージョンを確認してください。
package.json と pnpm-lock.yaml が揃った場合だけ pnpm install --frozen-lockfile を実行してください。
まだ docs だけの場合、アプリ生成や依存追加を行わずに準備を完了してください。
本番接続、デプロイ、秘密情報は不要です。Android SDK とエミュレーターは初回は不要です。
```

- ネットワークは制限付き。パッケージ管理用ドメインを許可し、不足する取得先だけ追加。最初は外部 API 接続、VPN、個人トークン不要。
- 初回は環境変数・シークレットとも空でよい。テストの日時は Asia/Tokyo を明示し、固定時計で月境界を検証する。環境変数をモバイルに埋め込んでも秘密は守れない。
- 公開リポジトリのため、実レシート、実際の家庭データ、署名鍵、Google の認証情報、本番 Cloudflare トークン、AI API キーを入れない。

### セットアップ確認用 Bash

Node.js と pnpm の準備後、リポジトリ直下で実行する。

```bash
set -eu
node --version
node -e 'if (process.versions.node.split(".")[0] !== "26") { console.error("Node.js 26.x required"); process.exit(1) }'
pnpm --version
if [ -f package.json ] && [ -f pnpm-lock.yaml ]; then
  pnpm install --frozen-lockfile
else
  echo "No workspace or lockfile yet. Skipping dependency installation."
fi
```

## 最初の開発タスク例

> docs/README.md から各仕様を確認する。初回から package.json の engines.node は 26.x、GitHub Actions の setup-node は node-version-file に .nvmrc を指定する。pnpm workspace に apps/mobile（Expo + TypeScript + SWR）、apps/api（Hono + Workers）、packages/contracts、packages/domain を作る。Node と pnpm のバージョンを固定し lockfile をコミットする。最初の PR で /health と架空の商品単価・購入履歴を返すローカル専用 API を用意し、Android 画面から SWR で取得・表示する。次の PR で認証付きの登録から再取得までをつなぐ。ルートに lint、typecheck、test を用意し、400g と350gの比較、容量不明、月境界をテストする。外部接続や本番デプロイをせず PR を作る。

## 試作版までの進め方

Codex 環境 kaimemo で実装し、dots が差分・テスト結果・画面をレビューする。対象は試作版に必要な変更。試用者が「レシートを登録し、家族の月計を見て、チラシからいつもの商品を買い物リストに追加する」までを一連の操作として検証する。

### 最初から API を通す

| 段階 | 接続先と検証範囲 |
| --- | --- |
| Codex・単体試験 | Hono のルート、認可、DB 処理を Workers 用 Vitest とローカルの D1・SQLite-backed Durable Objects で実行。画像・解析機能の追加時に R2・Queues も試す |
| GitHub Actions | 同一ランナーで Wrangler のローカル API と Android エミュレーターを起動。実際の HTTP クライアント、SWR、保存と再取得を通す。別のテストクライアントで家族の操作を再現する |
| PC なしの家族試用 | 専用の Cloudflare 環境 preview に同じ API を配置する計画。認証、HTTPS、2台の同期、端末失効を実機で確認する。本番と別のリソースを使う |

- ルートに dev:api、test:api、test:e2e 相当のコマンドを用意し、DB 移行と決定的な架空データ投入を再現可能にする。CI は空の状態から開始し、API の準備完了をタイムアウト付きで待ち、試験後に終了・破棄する。リモートバインディングを使わない。
- AVD からは例として `adb reverse tcp:8787 tcp:8787` でランナーの同一ポートへ転送する。HTTPS とテスト専用の信頼設定を使い、証明書検証を無効にしない。テスト用 CA、接続先、認証代替は E2E に限定する。
- Google、生成 AI、決済などの外部依存はテスト用に置換する。アプリから API を丸ごと置き換える UI 試験は補助扱い。テスト用の発行者でも署名・期限・所属・失効の検証を通す。初期の疎通用ルートは合成データ限定で外部に公開しない。
- 結合試験では A が1,200円登録、同じ家族の B が800円登録、A の再送後も両者で2,000円、別家族 C は参照・変更不可、B の除名後は再取得不可を確認する。キャッシュを消して API から再取得し永続性も確認する。
- Preview 用は Worker、D1、Durable Objects、R2、Queues、鍵、Google の設定を環境別に管理する。試用者を限定し、実費とデータの扱いを確認する。外部への初回配置や費用発生は事前確認。接続先が未準備なら合成データだけの端末内デモを別ビルドで提供し、「デモ・同期なし」を明示する。接続失敗時に黙ってデモへ切り替えない。

### 分かりやすさの合格条件

- 初回は家族の作成・参加を選べる。履歴ゼロでもホームに「レシートを撮る」「チラシを取り込む」と手入力の入口を表示。登録後は今月の支出と次にできる操作を示す。
- 読み取りの不確かな行から原画像と修正欄に移動できる。確定前に税込合計を確認でき、登録後も編集可能。処理中・未同期・失敗を区別し、再試行で入力を失わない。
- 特売には「普段248円 → 今回198円、50円お得」のような根拠、対象日・購入条件、元チラシとリスト追加をまとめる。比較不能なら理由を表示し、色や星だけで判断させない。
- 主要操作は48dp 以上のタップ領域を目安にし、日本語ラベル、読み上げ順、文字拡大、小画面を確認。初見の利用者が説明なしで登録→月計確認→特売追加に進めるかを実機試用で確認する。画像だけで操作性の実証済みとしない。

### レビューとマージ

1. 機能別に小さな PR を作る。dots が Codex の差分、依存・権限変更、要件、実行ログ、該当する画面画像を確認する。指摘は修正し、更新後の対象 SHA で再試験する。
2. 必須 CI が成功し、変更に応じた検証が済み、重大な未解決事項・レビュー指摘・競合がなく、リポジトリの保護規則を満たした PR は dots が個別の再承認を待たずマージする。保護規則を迂回しない。証跡が欠けた場合は該当 PR を保留し、独立した作業を進める。
3. main の結果を確認し、失敗時は修正を優先する。実機未確認、試用環境待ち、未実装機能を区別する。試用版の完成報告には APK、接続先の種別、確認済み操作、残課題を含める。マージの許可に本番公開や有料契約は含まれない。

## コード追加後の検証

以下は初回実装で追加するコマンド。現時点での実行対象には含めない。

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
```

- API はリポジトリに固定した Wrangler と Workers 用 Vitest で、D1、Durable Objects、R2、Queues をローカルで検証する。Google 公開鍵・AI・決済はモックを使い、テスト専用の鍵を実行時に生成する。本番で認証を迂回できる設定を作らない。
- テスト用の D1 と家庭 DB は毎回初期化可能にし、別家庭の拒否、同時更新、再送、移行を試す。アプリ側は SWR と端末 DB の境界を差し替えて検証する。
- 依存追加や lockfile 更新後はインストールを再実行する。環境の準備内容も変わる場合は Edit → Republish 後、新規タスクで確認する。

## GitHub Actions での Android 検証

以下はワークフローの実装要件。最初の画面から起動試験を導入し、機能追加と同じ PR で対象フローを拡充する。

| 実行契機 | 実施内容 | 確認する成果物 |
| --- | --- | --- |
| アプリ・共通コード・ビルド設定の PR | lint・型・単体試験後、Android エミュレーターで Maestro を実行 | テスト結果、主要画面の PNG、失敗時の動画・Logcat |
| UI に影響する変更 | dots が対象の Actions 実行を Codex に渡して画面レビューを依頼 | 対象 SHA、レビュー結果、修正前後の画像 |
| main 更新時または信頼済みの手動実行 | 同じ SHA で自動試験に合格後、Preview APK を生成して起動確認 | APK、SHA-256、インストール手順、試験結果 |

### エミュレーターと Maestro

1. Linux ランナーで KVM の利用可否を確認する。Node.js は .nvmrc、pnpm は packageManager を参照。JDK、Android SDK、AVD の API レベル・ABI、Maestro、Gradle Wrapper の版を固定する。画面ロックなし、日本語、Asia/Tokyo、合成データで再現可能にする。
2. 本番から分離した E2E 用 APK をビルドし、起動完了した AVD に adb でインストールする。Google 認証、AI、決済はテスト専用の代替実装を使う。外部サービスや本番シークレットへの接続は不要。権限は原則 contents: read とし、未信頼の PR コードに署名鍵を渡さない。
3. 初回は起動、ホーム表示、買い物リストへの牛乳追加、再起動後の保持を実装済みの範囲で試す。次にレシート画像・複数ページ PDF の取り込み、金額修正、月計、特売条件と掲載箇所、オフライン再送を [受け入れ例](product.md) と照合する。未対応フローを合格に含めない。
4. Maestro の takeScreenshot で主要画面と変更箇所を撮る。動画は操作前に録画を開始し、失敗時のみ残す。終了処理は失敗時も実行し、テストレポート、PNG、失敗時の動画とアプリの Logcat を Actions Artifacts に保存する。AVD 起動失敗時は起動ログを残す。検証失敗を成果物の保存成功で打ち消さない。
5. 成果物名には対象コミット SHA、実行 ID、再実行番号、端末条件を含める。公開可能な合成データだけを使い、ログ・画像の秘密情報を除外する。保存期間は7日を初期案とする。

### Codex による画面レビュー

- dots は PR、実際にテストした SHA、Actions 実行 URL、画像の場所、期待動作を環境 kaimemo の Codex に渡す。CI の成功と画像の目視レビューを別々に記録する。取得できなければ画像を添付するか、未確認と明記する。
- Codex は実際の画像を開き、小画面・大きなフォント、ライト／ダーク、長い商品名、金額桁、キーボード表示、空・読込中・エラー状態で、文字切れ、重なり、読みにくさ、ボタンの隠れ、税・特売条件の誤表示を点検する。未撮影の状態は追加撮影する。
- PR に「SHA／画面・端末条件／画像名／期待と実際／重要度／対応・再確認結果」を残す。操作不能、金額や条件の誤認、情報露出は修正して同じ条件で再実行し、新しい SHA の画像で再確認する。

### 家族が試せる Preview APK

- JavaScript と必要な静的資産を同梱し、Metro、Expo Go、PC なしで起動できる署名済み APK を作る。E2E 用の認証迂回を含めない。試用専用の applicationId と署名を使い、更新インストール用の鍵は保護された環境で管理する。本番署名やストア公開は行わない。
- ARM64 実機を対象に含める。可能なら AVD の ABI も含めた同一 APK を使い、開発サーバー停止状態で新規インストール、起動、再起動を確認する。ABI が異なる場合は実際に試験した APK を明記する。起動確認とバックエンドを必要とする機能の確認は区別する。
- Actions の対象実行 → Artifacts から ZIP を取得し、展開後に APK の SHA-256 を照合して試用端末にインストールする。実行 URL、SHA、対象 Android、使用する API 環境、モック範囲、既知の制限を添える。署名や試験が未完なら配布可能扱いにしない。

[GitHub Actions の成果物](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts) · [Maestro の画面取得](https://docs.maestro.dev/reference/commands-available/takescreenshot) · [Expo の APK](https://docs.expo.dev/build-reference/apk/)

## Android 実機での最終確認

Android ビルドが必要な段階で GitHub Actions または Android Studio に、採用した Expo SDK・Gradle と互換の JDK、Android SDK、Gradle Wrapper を用意する。必要なら専用のビルド環境を追加する。Windows の Android Studio と USB 実機でも検証できる。WSL や Docker は前提にしない。

- Expo Development Build で Google ログイン、SQLCipher、Keystore、カメラ、PDF 共有を確認する。Expo Go だけでは完了扱いにしない。
- Android の applicationId と開発用署名証明書を決めた後、Google の Android 用・サーバー向け Web 用クライアント ID を設定する。実機用の接続先や鍵は開発専用に分ける。
- 画面ロック未設定の端末と設定済み端末の両方で [必須試験](security.md) を確認する。2台で家族招待、オフライン復帰、失効後のアクセス拒否を試す。
- 公開用署名と本番デプロイは開発環境から分離する。PR のテストには本番シークレットを渡さない。
