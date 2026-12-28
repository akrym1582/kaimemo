# レシート解析の合成試験

## Android

接続試験 APK の取込 → OCR 設定。初期値は日本語 ML Kit。端末設定は次に選ぶ写真から適用し、未確定データには方式を記録する。既存の配布デモは同梱見本のみ。手入力パイロットと通常版の配布経路ではカメラ・画像を有効にしていない。

- 文字方式は原本を見ながら行別・全文訂正できる。許可行のみに絞り、Worker でも再検査する。既存の辞書に加えて「店名:山田商店」「商品:小麦粉500g1個210円」のような短い日本語の明示フィールドを許可する。任意の全文や住所、自由記述は許可しない。文字種だけでは氏名や指示文を完全に除外できない。送信前に利用者が全件をスクロールして確認する。送れない商品は候補の編集または手入力を使う。
- 画像方式は写真全体が初期値。必要に応じ、画像上を指でドラッグして切り抜き・黒塗りを行う。会員番号・氏名・決済情報・背景を必ず除去し、処理済み画像を目視する。除去しきれない場合は取消・削除して文字方式または手入力に戻る。自動切替なし。接続試験の画像方式では端末 OCR 原文は生成しない。[端末専用版](offline.md) では同じ仕上がりを送信せず、端末 OCR で読む。長辺1080px以下のグレースケール PNG を再構成する。EXIF、元ファイル名、元 URI、位置情報を含めない。送信用 PNG はメモリだけ。中断後は再加工・再確認が必要。
- どちらも候補に直接手を入れ、合計・税区分が一致した後に明示登録する。画像の合成応答は固定例。実モデルの読み取り精度は評価できない。入力途中の金額は文字列を保ち、半角・全角数字と正しい3桁区切りだけを整数に変換する。未入力や不正な値では登録しない。原本・初回候補は家族別 SQLCipher に24時間・最新10件、同期は確定した明細のみ。
- 通信断・拒否・応答消失では自動で再解析しない。同じ ID を再送しても予約済みなら拒否する。候補を失った場合は個別に開いて新しいジョブを準備し、利用枠を改めて消費することを確認してから再申請する。処理中のアプリ終了で開始済みの外部処理や課金を取り消せる保証はない。

## Worker

ローカル限定の scripts/local-test.sh が隔離 D1 へ luna.sql と合成上限を投入。pnpm test、pnpm test:security、Android CI で確認する。POST /v1/families/:id/luna だけを追加。既存の認証・DPoP・所属検査後に JSON 430,000 バイトまで受理し、PNG は320,000バイト・120万画素・長辺1280pxまで。署名、CRC、チャンク、展開長と行フィルターも検査する。URL、外部ツール、Files API、画像ストレージは使用しない。アプリの通信先は承認済み Worker のみ。画像は Worker で同期処理し、R2・Queue・D1 に書かない。チラシの合成経路は別。サーバーでの受付後も転送先・再試行を禁止。外部応答は64KiB以下、画像9秒、文字7.5秒。端末の既存の12秒中断とネイティブ15秒上限を延長しない。

## 接続先の選択

公開版の approvedProbe() は null。通常版 Worker の非公開承認記録だけで経路を1つ選ぶ。Azure を使う場合は [Azure 専用手順](azure-luna.md) に従う。以下の Unified Billing 用設定とは併用しない。

両経路とも文字・画像の推論強度は Worker で medium に固定する。非公開承認記録にも effort=medium が必要。以前の承認記録や別の強度は拒否する。端末から推論強度・モデル・URL は指定できない。画像の detail=high は画像の精細度で、推論強度とは独立している。

推論トークンを含む出力上限は4096のまま。上限までの予約額は変わらないが、推論量によって所要時間や実際の消費額は変わる。時間切れ・出力打ち切りでは予約を保持し、強度の自動変更や再送を行わない。

## Cloudflare AI Gateway と Unified Billing

端末 → 承認済み Worker → 同一アカウントの名前付き AI Gateway → GPT-6 Luna。外部 AI は初期無効。家族試用版の Worker とオフライン APK に接続設定を追加しない。OpenAI キー、外部 API トークン、任意 URL、動的ルート、別モデルを使用しない。Cloudflare がプロバイダー認証を管理する。Luna 自体は OpenAI のモデルであり、許可した入力は同社に渡る。

- [モデルと単価](https://developers.cloudflare.com/ai/models/openai/gpt-6-luna/)・[入力スキーマ](https://developers.cloudflare.com/ai/models/openai/gpt-6-luna/schema-input.json)・[バインディング](https://developers.cloudflare.com/ai-gateway/usage/worker-binding-methods/) に従い、AI.run の第1引数を `openai/gpt-6-luna` に固定。第2引数は Responses オブジェクトそのもの。input の user content は input_text または input_image（確認済み PNG の data URI）の一方だけ。instructions、text.format の strict JSON Schema、store:false、service_tier:default、stream:false、tools:[]、tool_choice:none、reasoning.effort:medium、max_output_tokens:4096（推論分含む）。第3引数の gateway は id:kaimemo、skipCache:true、collectLog:false。シグナルと returnRawResponse:true で時間・応答サイズを制限する。再試行オプションも代替経路も設定しない。
- [プロバイダー固有経路](https://developers.cloudflare.com/ai-gateway/usage/providers/openai/) は使わない。Cloudflare の公開スキーマは input 配列の要素と text.format の内部を厳密には規定しない。store 等の追加フィールドの転送、画像と strict の併用、returnRawResponse の生応答形式、signal による実処理の中断、collectLog・skipCache の反映、応答のモデル名・構造・usage は実環境では未検証。ログとキャッシュは Gateway 側でも事前に無効化し、確認できなければ呼び出さない。中断後の課金停止は保証されない。応答はモデル名 gpt-6-luna、保存なし、標準 tier、ツールなし、completed、任意の先頭 reasoning 1件と assistant の output_text 1件、usage の input_tokens・output_tokens・total_tokens を確認。Zod、金額、税、許可入力との照合を行う。異なる形式・拒否・キャッシュヒット・上限超過では停止し、再送しない。モデル出力や reasoning、応答 ID を台帳やログに残さない。

## Unified Billing 接続試験の事前条件

1. 管理者が同じアカウントに **既存** の専用 Gateway `kaimemo` を確認する。名前の省略や default は不可。存在しなければ停止する。新規作成・変更は別承認。Authenticated Gateway で外部からの無認証利用を禁止する。[Unified Billing](https://developers.cloudflare.com/ai-gateway/features/unified-billing/) を確認し、保存済み BYOK は全て無し（特に default 別名は課金方式より優先）。自動再試行、フォールバック、動的経路、外部転送、キャッシュ、ログと本文保存、トレース、Worker のリクエスト記録を無効にする。第三者モデルへの ZDR を有効にする。ZDR は Cloudflare 管理認証時のプロバイダー側の保存制限で、Gateway ログ設定とは別。store:false 単独では保持ゼロ、国内処理は保証されない。
2. 所有者が既存のプリペイド残高 US$0.05 以上と自動補充オフ、対象モデルと料金を照合する。Free プランでも無料とは限らない。クレジット購入時は5%の手数料。例外的に残高が負になり後日請求される場合がある。購入、カード登録、プラン変更は行わない。残高不明・不足や同時消費の恐れがあれば停止する。
3. 管理画面で所有者が確認すれば運用トークンは不要。代行確認も対象だけの Individual AI Gateway Read に限定し、ログ・鍵の閲覧は不要。残高は所有者が確認する。実行用の Worker は承認済み隔離環境に限り Wrangler の ai.binding を AI とする。AI バインディングはローカル開発時にも外部接続し得るため合成試験・公開 CI には設定しない。別途配置する場合のみ対象の Workers Scripts Edit と D1 Edit を管理者に許可し、アプリにも Worker の実行時にも管理用トークンは渡さない。
4. ハッシュ承認は、文字列配列または PNG の Base64 文字列を JSON.stringify し UTF-8 SHA-256 を base64url 化する。個人情報を含まない架空の2入力のみ。非公開の approvedProbe() でモデル・上記の照合結果・ハッシュ・最悪入力数・検証時刻と期限（Unix 秒、最長15分）をレビューする。公開版は null。設定は照合時点の申告であり、バインディング経由で残高・BYOK・ログ設定を監視できない。試験中は設定を固定し、保証できなければ開かない。通常版の承認、専用 D1/DO、端末認証・所属確認を省略しない。
5. 専用 D1 の luna.sql と期限付き luna_policy 1行を確認する。全体と本人の日・月上限は各50,000,000ナノ米ドル以下、画像は1枚、合計バイト制限も設定。原子的な予約で本人・家族・端末毎の直近60秒12回制限、日次バイト・画像数、重複、期限、失効、所属を検査。実接続試験にはさらに全期間で各方式1回、全予約合計50,000,000以下を適用する。429・失敗・不明・期限切れでも予約を解放しない。試験中に台帳を初期化しない。
6. 通常短文は100万トークンあたり入力 US$0.10、出力 US$0.50。台帳では長文キャッシュ書込と長文出力の高い単価を使い、入力×250＋出力×750 ナノ米ドルを保守的に計上する。入力上限64,000なら各 US$0.019072、2回で US$0.038144。これは条件付きの予約額で実費予測ではない。合成テストの32,000/64,000は仮設定。画像、指示、スキーマ等も含む実際の最悪入力数の裏付けが得られなければ試験不可。出力上限だけでは入力費用を制限できない。実応答後の上限検査で既発生の費用は取り消せない。
7. すべての条件と最終承認が揃った後だけ合成各1件で正解、利用量、請求、Worker CPU と処理時間を照合する。Free 枠適合、実機からの接続、実データ利用・配布は未検証。実レシート・課金設定変更は対象外。
