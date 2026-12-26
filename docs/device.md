# 第2段階の接続と検証

家計簿 → 家族と端末 を開く。家計簿の購入履歴と牛乳リストは架空のサンプルのまま。家族の登録ラベルだけを、認証後に家族別の SQLite に書き、読み直して端末に暗号化保存する。明細同期や実データの取り込みは次の段階。

## Google 接続なしで検証

- Node 26、pnpm 11 でルートの `pnpm install --frozen-lockfile`、`pnpm lint`、`pnpm typecheck`、`pnpm test` を実行する。
- 8787 と 8788 を空け、`pnpm test:security` を実行。使い捨て CA と署名鍵を生成し、空のローカル D1 を移行する。別プロセスのテスト発行者が架空の ID トークンを発行する。Wrangler で署名・nonce 検証からセッション、招待、DO の書き込みと再取得までを試す。期限試験は専用 D1 の時刻列を変更する。テスト後のローカル状態は再利用しない。TLS 証明書を作り直すため、既存の開発ビルドでは再ビルドが必要。
- Android は [Actions](../.github/workflows/android.yml) の AOSP 専用端末で実行。試験用 APK は「架空アカウントでログイン」→「家族を作成」→「暗号化して再読込済み」→アプリ再起動→「保存した端末で再接続」→「わが家を開く」。署名は Android Keystore、更新トークンは SecureStore、端末 DB は SQLCipher。異なる鍵での再オープン拒否、正しい鍵での再読込、暗号化ヘッダも検査する。QR の内容・鍵・トークン・DB は成果物に含めない。
- demo には家族画面の入口もローカル CA もない。ログインしない端末内サンプル専用で、同期できない。

## 実機向け開発設定（未接続）

1. 開発専用の Google プロジェクトで Android クライアントに仮 ID `jp.kaimemo.dev` と開発署名の SHA-1 を登録し、サーバー用 Web クライアント ID を用意する。クライアントシークレットはアプリに入れない。
2. `apps/api/.dev.vars`（Git 除外）に `GOOGLE_CLIENT_ID` と `ACCESS_KEY` を設定する。前者は Web クライアント ID、後者は開発用に生成した32バイト以上の乱数の base64url 文字列。テスト用の `LOCAL_TEST_JWK` は指定しない。Google の公開鍵取得には開発環境から www.googleapis.com への HTTPS 接続が必要。
3. ルートで `bash scripts/tls.sh` → `pnpm db:migrate` → `pnpm dev:api`。別シェルで `EXPO_PUBLIC_GOOGLE_CLIENT_ID` に同じ Web クライアント ID を設定し、[開発ビルド](../README.md) の手順で起動する。2台なら端末ごとに adb reverse を設定する。認証画面には Credential Manager を使う。Google Play 開発者サービスのある試験端末と許可済みテストアカウントだけを使う。
4. 管理者の「招待 QR を表示」から10分以内にもう一台で読み、家族名を確認して参加。招待は1回で失効。端末一覧の識別子を相手端末と照合して遠隔失効を試す。失効した鍵は再利用しない。アプリデータ消去は未送信データも消すため、今段階の空の試験端末でのみ行う。

## 認可と限界

- ローカル専用の HTTPS API。OIDC の署名・発行者・宛先・時刻・一度だけ使える3分の nonce を検証。Google sub を内部識別子に変換する。通常の操作は有効期間10分の JWT と毎回の ES256 DPoP 証明を使用。署名対象はメソッド、クエリを除く URL、時刻（±60秒）、一意 ID、通常 API ではアクセストークンのハッシュ。証明の再利用は D1 の複合主キーで拒否する。
- 更新トークンの原文は更新時だけ送る。D1 にハッシュを格納し、未使用90日で期限切れ。旧ハッシュの記録と置換を同じ SQL 更新で行い、同じ鍵での使い回し時はセッションを失効する。
- 家族データを読む前に D1 のプライマリでユーザー、端末、セッション、所属、役割を照合する。管理者だけが招待・除名・家族削除できる。最後の管理者は退出できない。SQLCipher の確認・鍵の検証に失敗すると端末保存を中止する。鍵の消失時は再認証が必要。
- OS ロック、生体登録、独自 PIN は必須にしていない。端末の拾得者によるアプリ操作は防げない。遠隔失効はサーバーへの次の要求から有効で、オフラインの画面やファイルの遠隔消去を保証しない。端末キャッシュの削除、オフライン期限、重要操作の再認証、D1 と DO の障害時の復旧、利用制限は外部試用前に再確認する。

実機で未検証の項目は Google ログイン、未ロック実機での再起動、ハードウェア保護状況、2台の QR 招待、失効とカメラ。Cloudflare 外部配置・本番設定・費用発生の操作は行わない。

[Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect) ・ [Credential Manager](https://developer.android.com/identity/sign-in/credential-manager-siwg) ・ [RFC 9449](https://www.rfc-editor.org/rfc/rfc9449) ・ [Expo SQLite](https://docs.expo.dev/versions/v55.0.0/sdk/sqlite/)
