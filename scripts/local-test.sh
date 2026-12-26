# Source only from isolated integration runs. No checked-in or development credentials.
state=$(mktemp -d)
node scripts/issuer.mjs > "$state/issuer.log" 2>&1 &
issuer=$!
for attempt in {1..50}; do
 if curl -s --cacert .tls/ca.crt https://127.0.0.1:8788/ >/dev/null; then break; fi
 sleep .2
done
kill -0 "$issuer"
pnpm db:migrate --persist-to "$state/db"
setsid pnpm dev:api ${RECEIPT_RETRY:+--test-scheduled} --persist-to "$state/db" --env-file "$PWD/.tls/.env.e2e" > "$state/worker.log" 2>&1 &
worker=$!
curl --retry 30 --retry-connrefused --retry-delay 1 --max-time 5 --cacert .tls/ca.crt -fsS https://127.0.0.1:8787/health | grep -q '"ok":true'
