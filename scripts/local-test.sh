# Source only from isolated integration runs. No checked-in or development credentials.
state=$(mktemp -d)
node scripts/issuer.mjs > "$state/issuer.log" 2>&1 &
issuer=$!
for attempt in {1..50}; do
 if curl -s --cacert .tls/ca.crt https://127.0.0.1:8788/ >/dev/null; then break; fi
 sleep .2
done
kill -0 "$issuer"
config=()
if [[ ${MANUAL_TEST:-} == yes ]];then
 config=(--config wrangler.manual.jsonc)
 sed -i '/^AI_/d' .tls/.env.e2e
fi
pnpm db:migrate --persist-to "$state/db" "${config[@]}"
if [[ ${MANUAL_TEST:-} == yes && ${mode:-} == manual ]];then
 pnpm --filter @kaimemo/api exec wrangler d1 execute DB --config wrangler.manual.jsonc --local --persist-to "$state/db" --command "$(node scripts/pilot-fixtures.mjs pair | sed -n 1p) INSERT INTO enrollment(singleton,slot) VALUES(1,2);"
elif [[ ${REGULAR_TEST:-} == yes ]];then
 echo 'REGULAR_SIGNUP=local-v1' >> .tls/.env.e2e
 pnpm --filter @kaimemo/api exec wrangler d1 execute DB --local --persist-to "$state/db" --file regular.sql
 pnpm --filter @kaimemo/api exec wrangler d1 execute DB --local --persist-to "$state/db" --command "INSERT INTO trial_policy VALUES(1,1,500000000,500000000,20);"
elif [[ ${MANUAL_TEST:-} != yes ]];then
# Only the disposable local D1 receives a simulation policy.
pnpm --filter @kaimemo/api exec wrangler d1 execute DB --local --persist-to "$state/db" --command "INSERT INTO trial_policy VALUES(1,1,500000000,500000000,20);$(node scripts/pilot-fixtures.mjs)"
fi
if [[ ${MANUAL_TEST:-} != yes ]];then
 pnpm --filter @kaimemo/api exec wrangler d1 execute DB --local --persist-to "$state/db" --file luna.sql
 pnpm --filter @kaimemo/api exec wrangler d1 execute DB --local --persist-to "$state/db" --command "INSERT INTO luna_policy VALUES(1,unixepoch()+7200,200000000,400000000,100000000,200000000,4000000,12);"
fi
setsid pnpm dev:api "${config[@]}" ${RECEIPT_RETRY:+--test-scheduled} --persist-to "$state/db" --env-file "$PWD/.tls/.env.e2e" > "$state/worker.log" 2>&1 &
worker=$!
curl --retry 30 --retry-connrefused --retry-delay 1 --max-time 5 --cacert .tls/ca.crt -fsS https://127.0.0.1:8787/health | grep -q '"ok":true'
