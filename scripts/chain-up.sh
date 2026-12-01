#!/usr/bin/env bash
# Starts the development chain for BlockCert without the rest of the napay stack:
#  1. the napay development Besu (container wallet-besu, chainId 2118) if it is stopped;
#  2. the BlockCert chain bridge on 127.0.0.1:8545.
# Only wallet-besu is started: napay wallet, backoffice and gateway are not touched.
# The container and its network are created by napay's start-localhost.sh (first run only).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BESU=wallet-besu
NETWORK=napay_local_chain

if ! docker network inspect "$NETWORK" >/dev/null 2>&1 || ! docker inspect "$BESU" >/dev/null 2>&1; then
  echo "napay chain not found ($BESU / $NETWORK)."
  echo "Run napay's start-localhost.sh once to create it, then retry."
  exit 1
fi

if [ "$(docker inspect -f '{{.State.Running}}' "$BESU")" != "true" ]; then
  echo "Starting $BESU (napay development Besu)..."
  docker start "$BESU" >/dev/null
fi

printf 'Waiting for %s' "$BESU"
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$BESU")" = "healthy" ] && break
  printf '.'
  sleep 2
done
echo
[ "$(docker inspect -f '{{.State.Health.Status}}' "$BESU")" = "healthy" ] || { echo "$BESU is not healthy"; exit 1; }

docker compose -f "$ROOT/dev/chain-bridge/compose.yml" up -d >/dev/null

for _ in $(seq 1 15); do
  CHAIN_ID=$(curl -s -X POST -H 'content-type: application/json' \
    --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:8545/ \
    | sed -n 's/.*"result":"\(0x[0-9a-f]*\)".*/\1/p') || true
  [ -n "${CHAIN_ID:-}" ] && break
  sleep 1
done
[ "${CHAIN_ID:-}" = "0x846" ] || { echo "Bridge not answering with chainId 2118"; exit 1; }
echo "Chain ready: chainId 2118 on http://127.0.0.1:8545"
