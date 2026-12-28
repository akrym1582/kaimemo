# Azure Foundry での合成レシート試験（未開通）

端末 → 通常版専用 HTTPS Worker → 認証必須の Cloudflare AI Gateway `kaimemo` → Azure OpenAI。端末は既存の認証付き POST /v1/families/:id/luna のみ。既存の家族試用版、オフライン版、通常版の配布 APK には接続機能を追加しない。実行には別途承認した隔離環境を使う。

## プロトコルと未確認箇所

- [Cloudflare の Azure 専用仕様](https://developers.cloudflare.com/ai-gateway/usage/providers/azureopenai/) に合わせ、固定ホスト gateway.ai.cloudflare.com の /v1/{account}/kaimemo/azure-openai/{resource}/{deployment}/chat/completions?api-version=2025-04-01-preview に POST。Azure のエンドポイントや任意 URL には転送しない。[Worker バインディング](https://developers.cloudflare.com/ai-gateway/usage/worker-binding-methods/) の AI.run や gateway メソッドではこのパスの Azure 認証を確認できず、専用経路で fetch を1回だけ行う。Responses や別モデルへの代替なし。
- [Microsoft のモデル表](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure?pivots=azure-openai) には gpt-6-luna（2026-09-22）の画像入力、Chat Completions、構造化出力の記載がある。[推論モデルの制約](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/reasoning) に合わせ tools なし、reasoning_effort は文字・画像ともに medium、max_completion_tokens は推論込み4096。文字か確認済み PNG の data URI の一方を送り、response_format に strict JSON Schema を指定する。
- [Cloudflare の Azure SDK 例](https://developers.cloudflare.com/ai-gateway/usage/providers/azureopenai/) と同様に、Worker が承認済みの deployment を URL と本文の model に共通で使う。モデル名を検査する Gateway ポリシーでは、URL だけ指定して本文から model を省略すると拒否された。アプリからの model・deployment 指定は受け付けない。

## 確認した範囲

認証付き Gateway へ直接、合成テキストと合成 PNG をそれぞれ low で送った試験では、日付版 2025-04-01-preview の Chat Completions で両方とも成功した。構造化した明細と利用量を受け取り、応答のモデル名は既存の検査に適合した。数量と同額の別明細も照合した。小計・税額は明細からの計算値で、印刷値の読み取りは未測定。

これは変更前の low の記録。medium での速度や精度はこの試験から推定できない。この結果は通常版 Worker を経由した実接続や端末からの一貫試験、実家族・実レシート、実請求の確認を含まない。対象デプロイや API 版を変更する際は [Azure API の変更履歴](https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle) と互換性を改めて確認し、エラー時も自動で版を切り替えない。

## 管理者が承認前に確認する項目

1. [保存キー](https://developers.cloudflare.com/ai-gateway/configuration/bring-your-own-keys/) は Azure の default だけを参照する。キーの値は表示・コピーしない。リソースとデプロイが対象モデルに対応し、Gateway の制限が Azure 経路を許可するか確認する。認証必須、[Require provider credentials](https://developers.cloudflare.com/ai-gateway/features/unified-billing/#prevent-unified-billing-fallback-for-byok-third-party-providers) 有効、キャッシュ・ログ・本文保存・トレース・再試行・代替・動的経路を無効にする。条件が揃っていなければ停止する。設定変更は別承認。リクエストでも cf-aig-byok-alias=default、cf-aig-no-wholesale=true、cf-aig-collect-log=false、cf-aig-skip-cache=true、cf-aig-max-attempts=1 を固定し、リダイレクトには追従しない。Azure の api-key や Authorization は付けない。
2. 別途承認後に管理者が [Individual AI Gateway Run](https://developers.cloudflare.com/ai-gateway/configuration/authentication/#scope-a-token-to-specific-gateways) のみ、指定 Gateway kaimemo だけの短期アカウント所有トークンを隔離 Worker Secret の AIG_RUN_TOKEN に設定する。これは cf-aig-authorization 用で、Azure キーは不要。アカウント全体の Run、Read、Edit は不要。Git、CI、端末、チャット、ログには渡さない。試験後に失効・削除する。Worker の AI binding は併設しない。
3. Cloudflare 管理資格情報向け ZDR は BYOK に適用されない。store:false も保存ゼロを保証しない。[Azure のデータ処理](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/openai/data-privacy) で配置地域、監視と保持、契約を確認する。利用者の同意と送信内容確認を省略しない。試験は個人情報のない固定合成2件のみ。
4. サーバーの非公開 approvedProbe() で billing=azure-byok、effort=medium、model=gpt-6-luna、byok=default、gateway=kaimemo、account（32桁小文字16進）、resource、deployment、apiVersion を固定。requireProviderCredentials、privacyReviewed、versionVerified、boundsVerified は確認後だけ true、logging、cache、retries、fallbacks は false。verifiedAt と expires は Unix 秒で最大15分。textHash、imageHash は文字列配列または PNG の Base64 文字列の JSON.stringify を UTF-8 SHA-256 base64url 化。text、image は各最悪入力トークン数。これらは管理者の確認記録で、実際の設定を監視するものではない。公開版は null を維持する。

## 費用と停止条件

[Azure 契約単価](https://azure.microsoft.com/pricing/details/cognitive-services/openai-service/) で課金される。Cloudflare クレジット残高や [Azure の TPM/RPM](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/quota) は費用上限にならない。実際の tier、長文、画像、キャッシュ書込、地域差等を含む最高単価を1トークン当たり整数ナノ米ドルに切り上げて inputNanoUsd、outputNanoUsd に指定する。安全側の最低予約単価は250、750。これは Azure 価格の保証ではない。

合成テストの仮単価300、900なら、入力12000・24000と出力各4096で予約額は US$0.0072864 と US$0.0108864、計 US$0.0181728。実際の文字・画像、指示、schema を含む最悪トークン数は未確定。単価・上限を裏付けられなければ停止する。事後の usage 検査では既発生の請求を防げない。

隔離 D1 に luna.sql と期限付き luna_policy を準備し、本人・全体の日月各上限は50000000ナノ米ドル以下、画像1枚、バイト上限も指定。認証・所属・DPoP を確認し、D1 で全期間各方式1回、1回 US$0.025 未満・合計 US$0.05 以下を送信前に原子的に予約する。台帳は途中で消去しない。文字が正常なら画像へ。成功時は prompt_tokens と completion_tokens を total_tokens と照合し保守単価で記帳する。実際の Azure 請求と別に照合する。2044、429、時間切れ、未知の形式、上限超過では全額予約を残し再送せず試験を終了する。画像・原文・応答 ID・トークンは台帳に残さない。

ローカルは pnpm test と pnpm test:security を使用。Azure の HTTP はテストダブルだけ。Worker 経由の実認証・処理時間・請求・実機での精度は未検証。
