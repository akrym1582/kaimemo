#!/usr/bin/env bash
set -euo pipefail
cleanup(){
 if [[ -n ${worker:-} ]]; then kill -- -"$worker" || true; fi
 if [[ -n ${issuer:-} ]]; then kill "$issuer" || true; fi
}
trap cleanup EXIT
bash scripts/tls.sh 2>/dev/null
export RECEIPT_RETRY=once
source scripts/local-test.sh
SECURITY_STATE="$state/db" NODE_EXTRA_CA_CERTS=$PWD/.tls/ca.crt node --test scripts/security.test.mjs
