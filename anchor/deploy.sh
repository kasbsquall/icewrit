#!/usr/bin/env bash
# Builds the anchor contract, deploys it on testnet and anchors the proposals listed in a
# digest file (one line per proposal: name|id|keys JSON|receipts JSON, from
# `npm run --silent icewrit -- anchor <proposal.json> --args`, where name is the case folder). Needs stellar-cli 30 and a funded
# testnet identity; creates one named "icewrit" if it does not exist.
#
#   anchor/deploy.sh <digest-file> <log-dir>
set -euo pipefail
DIGESTS=$1
LOGS=$2
cd "$(dirname "$0")"
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-target}
stellar contract build >"$LOGS/build.log" 2>&1
WASM=$CARGO_TARGET_DIR/wasm32v1-none/release/icewrit_anchor.wasm
stellar keys address icewrit >/dev/null 2>&1 || stellar keys generate icewrit --network testnet --fund >"$LOGS/key.log" 2>&1
echo "author $(stellar keys address icewrit)"
echo "wasm $(sha256sum "$WASM" | cut -d' ' -f1)"
CID=$(stellar contract deploy --wasm "$WASM" --source-account icewrit --network testnet 2>"$LOGS/deploy.log")
echo "contract $CID"
while IFS='|' read -r name id keys receipts; do
  out=$(stellar contract invoke --id "$CID" --source-account icewrit --network testnet -- anchor --author icewrit --keys "$keys" --receipts "$receipts" 2>"$LOGS/anchor-$name.log")
  echo "anchored $name expected $id returned $out"
done <"$DIGESTS"
