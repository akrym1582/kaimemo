# kaimemo の Codex Cloud 環境

[開発資料](README.md) / [公式の環境作成ガイド](https://learn.chatgpt.com/docs/environments/cloud-environments)

## 最初は開発用を1つ

Web またはデスクトップの Settings → Codex Cloud → Environments → Create environment で対象リポジトリを選び、Get started を実行する。以下を環境作成時の依頼に使う。設定とテスト結果を確認して Publish し、新しいタスクで動作確認する。これは設定案であり、作成済み環境ではない。

```text
環境名は kaimemo-dev。対象は akrym1582/kaimemo のみ。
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

> docs/README.md から各仕様を確認する。初回から package.json の engines.node は 26.x、GitHub Actions の setup-node は node-version-file に .nvmrc を指定する。pnpm workspace に apps/mobile（Expo + TypeScript + SWR）、apps/api（Hono + Workers）、packages/contracts、packages/domain を作る。Node と pnpm のバージョンを固定し lockfile をコミットする。初回は公開データのない /health と架空の商品単価比較に限定する。ルートに lint、typecheck、test を用意し、400g と350gの比較、容量不明、月境界をテストする。外部接続や本番デプロイをせず PR を作る。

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

## Android は別の検証経路

Android ビルドが必要な段階で GitHub Actions または Android Studio に、採用した Expo SDK・Gradle と互換の JDK、Android SDK、Gradle Wrapper を用意する。必要なら専用のビルド環境を追加する。Windows の Android Studio と USB 実機でも検証できる。WSL や Docker は前提にしない。

- Expo Development Build で Google ログイン、SQLCipher、Keystore、カメラ、PDF 共有を確認する。Expo Go だけでは完了扱いにしない。
- Android の applicationId と開発用署名証明書を決めた後、Google の Android 用・サーバー向け Web 用クライアント ID を設定する。実機用の接続先や鍵は開発専用に分ける。
- 画面ロック未設定の端末と設定済み端末の両方で [必須試験](security.md) を確認する。2台で家族招待、オフライン復帰、失効後のアクセス拒否を試す。
- 公開用署名と本番デプロイは開発環境から分離する。PR のテストには本番シークレットを渡さない。
