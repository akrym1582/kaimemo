# kaimemo Android

第1段階は架空のヨーグルト2件と牛乳のリストだけを扱う。[原案と検証条件](docs/README.md)・[デモの導入](docs/demo.md)。

## ローカルで試す

リポジトリ直下で Node を .nvmrc に合わせ、package.json 指定の pnpm を使う。Codex 環境でシェルの初期値が異なる場合は `source /workspace/.tooling/activate.sh`。HOME が読み取り専用の場合は書き込み可能な作業用ディレクトリを HOME に指定する。

```bash
node -e 'if(process.versions.node.split(".")[0]!==require("node:fs").readFileSync(".nvmrc","utf8").trim()) process.exit(1)'
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
bash scripts/tls.sh
pnpm dev:api
```

別シェルで `curl --cacert .tls/ca.crt https://127.0.0.1:8787/history` と /health を確認する。固定データは Worker 起動ごとに同じ2件。DB・移行・外部 AI 呼び出しはまだなく、利用件数・推定原価は0。鍵はコミットしない。証明書は1日有効。再生成時には API と Android の両方を作り直す。

Android SDK と JDK 17 がある環境で開発する場合は AVD 起動後に次を実行する。prebuild は生成済み android を作り直す。

```bash
adb reverse tcp:8787 tcp:8787
cd apps/mobile
export EXPO_PUBLIC_MODE=dev
pnpm exec expo prebuild --platform android --clean --no-install
pnpm exec expo run:android
```

## 結合試験と署名

[Actions](.github/workflows/android.yml) は PR head の SHA を直接取得。Linux、KVM、API 35 x86_64、JDK 17、Gradle 9.0.0、Maestro 2.0.10 を使う。手元での再現は API を停止し、同条件の空の AVD を起動後、ルートで `bash scripts/build.sh e2e` → `pnpm test:e2e`。データを消去し画面設定を変えるため試験専用の端末に限る。HTTPS の信頼先はローカル用 APK の 127.0.0.1 だけに限定する。切断中はエラーを表示し、再接続後に再取得する。

main で同じコミットの試験通過後にのみ別 ID の demo を生成。実行限りの鍵で署名し、開発サーバーなしで同一 APK を AVD で検証する。失敗時は APK を配布しない。継続更新には別途保護したデモ専用署名鍵が必要。リリース用の設定はない。

## 次のレビュー単位

1. Google OIDC、DPoP、D1 の所属と失効、家庭別 Durable Objects、SQLCipher を接続。署名再送・鍵消失・除名・別家族拒否・暗号化不能時の保存拒否を検証する。
2. 手入力から再取得までの登録・編集・取消と同期。A/B 合計2,000円、再送、キャッシュ消去、減額後1,900円を検証する。
3. レシートから確定までを実装し、次に PDF の失敗ページ再処理、利用量・実費の分離、特売条件とリスト追加を検証する。
4. preview 専用の Worker・D1・DO・R2・Queues・Google 設定と費用を確認してから外部配置する。未ロック実機の鍵・紛失対策、家族2台、ログイン、カメラ、PDF 共有、遠隔失効、初見操作は実機試験待ち。
