#!/bin/sh
# Deploys BlockCertRegistry on the PRODUCTION TTS chain (chainId 2118, zero gas), one registry
# per Cloudflare environment (SIP-012). Runs inside the Foundry container:
#   BC_ENV=staging REGISTRY_OWNER=0x... npm run contracts:deploy-2118
# - Owner: REGISTRY_OWNER, an address you control (it can pause the registry and transfer
#   ownership). The deployer is a throwaway key with no privileges (gas is zero, no funds),
#   kept in .foundry-home/ (git-ignored) only to sign this one transaction.
# - RPC access: bearer token read from .foundry-home/rpc-auth-2118.token (git-ignored, 600),
#   sent as a header by cast (ETH_RPC_HEADERS), never on the command line.
# - Writes deployments/2118-<env>.json (public data: address, tx, owner, code hash).
#   Refuses to deploy twice for the same environment unless FORCE=1.
set -eu

ENV=${BC_ENV:-}
case "$ENV" in staging | production) ;; *) echo "BC_ENV must be staging or production"; exit 1 ;; esac
OWNER=${REGISTRY_OWNER:-}
RPC=${RPC_URL:-https://poa.jamprojects.it}
OUT_DIR=${DEPLOYMENTS_DIR:-/work/deployments}
OUT="$OUT_DIR/2118-$ENV.json"
TOKEN_FILE=${RPC_AUTH_FILE:-/work/.foundry-home/rpc-auth-2118.token}
KEY_FILE=/work/.foundry-home/deployer-2118-$ENV.key

echo "$OWNER" | grep -Eq '^0x[0-9a-fA-F]{40}$' || { echo "REGISTRY_OWNER must be an address you control"; exit 1; }
[ "$(echo "$OWNER" | tr 'A-F' 'a-f')" != "0x0000000000000000000000000000000000000000" ] || { echo "REGISTRY_OWNER cannot be zero"; exit 1; }
[ ! -e "$OUT" ] || [ "${FORCE:-0}" = "1" ] || { echo "$OUT exists: already deployed (FORCE=1 to deploy a new registry)"; exit 1; }
[ -s "$TOKEN_FILE" ] || { echo "missing $TOKEN_FILE (see SIP-012)"; exit 1; }
ETH_RPC_HEADERS="Authorization: Bearer $(cat "$TOKEN_FILE")"
export ETH_RPC_HEADERS

[ "$(cast chain-id --rpc-url "$RPC")" = "2118" ] || { echo "not chain 2118 (or RPC refused)"; exit 1; }

if [ ! -s "$KEY_FILE" ]; then
  umask 077
  cast wallet new --json | sed -n 's/.*"private_key": *"\(0x[0-9a-fA-F]*\)".*/\1/p' > "$KEY_FILE"
fi
KEY=$(cat "$KEY_FILE")
DEPLOYER=$(cast wallet address --private-key "$KEY")
echo "environment $ENV, deployer $DEPLOYER, owner $OWNER"

forge build --force >/dev/null
BYTECODE=$(forge inspect BlockCertRegistry bytecode)
RECEIPT=$(cast send --rpc-url "$RPC" --private-key "$KEY" --legacy --gas-price 0 --json \
  --create "$BYTECODE" "constructor(address)" "$OWNER")
field() { echo "$RECEIPT" | sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; }
STATUS=$(field status)
REGISTRY=$(field contractAddress | tr 'A-F' 'a-f')
TX=$(field transactionHash)
BLOCK=$(cast to-dec "$(field blockNumber)")
[ "$STATUS" = "0x1" ] && [ -n "$REGISTRY" ] || { echo "deploy failed: status $STATUS"; exit 1; }

CODE=$(cast code "$REGISTRY" --rpc-url "$RPC")
[ "${#CODE}" -gt 2 ] || { echo "no code at $REGISTRY"; exit 1; }
ONCHAIN_OWNER=$(cast call "$REGISTRY" "owner()(address)" --rpc-url "$RPC" | tr 'A-F' 'a-f')
[ "$ONCHAIN_OWNER" = "$(echo "$OWNER" | tr 'A-F' 'a-f')" ] || { echo "owner mismatch: $ONCHAIN_OWNER"; exit 1; }

mkdir -p "$OUT_DIR"
cat > "$OUT" <<JSON
{
  "chainId": 2118,
  "environment": "$ENV",
  "registry": "$REGISTRY",
  "owner": "$ONCHAIN_OWNER",
  "deployer": "$(echo "$DEPLOYER" | tr 'A-F' 'a-f')",
  "transaction": "$TX",
  "block": $BLOCK,
  "deployedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "compiler": { "solc": "0.8.24", "evmVersion": "london", "optimizerRuns": 200 },
  "runtimeCodeKeccak": "$(cast keccak "$CODE")"
}
JSON
echo "registry $REGISTRY (tx $TX, block $BLOCK)"
echo "put this address in wrangler.jsonc, env.$ENV CHAINS registryAddress"
