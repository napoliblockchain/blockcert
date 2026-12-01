#!/bin/sh
# Deploys BlockCertRegistry on the napay DEVELOPMENT Besu (chainId 2118, zero gas) and
# certifies one test hash, so the Worker integration test has a real tx to inspect.
# Runs inside the Foundry container on the napay_local_chain network:
#   FORGE_NETWORK=napay_local_chain scripts/forge.sh "sh script/deploy-napay-dev.sh"
# The deployer key is a throwaway local key (zero gas = no value), created on first run in
# .foundry-home/ (git-ignored). Never use this script for a real chain.
set -eu

RPC=http://wallet-besu:8545
KEY_FILE=/work/.foundry-home/napay-dev-deployer.key

[ "$(cast chain-id --rpc-url $RPC)" = "2118" ] || { echo "not the napay dev chain"; exit 1; }

if [ ! -s "$KEY_FILE" ]; then
  umask 077
  cast wallet new --json | sed -n 's/.*"private_key": *"\(0x[0-9a-fA-F]*\)".*/\1/p' > "$KEY_FILE"
fi
KEY=$(cat "$KEY_FILE")
DEPLOYER=$(cast wallet address --private-key "$KEY")
NONCE=$(cast nonce "$DEPLOYER" --rpc-url $RPC)

echo "deployer $DEPLOYER (nonce $NONCE)"
REGISTRY_OWNER=$DEPLOYER forge script script/Deploy.s.sol --rpc-url $RPC --private-key "$KEY" \
  --broadcast --legacy --with-gas-price 0 2>&1 | grep -E "registry|owner|ONCHAIN EXECUTION COMPLETE|Error"
REGISTRY=$(cast compute-address "$DEPLOYER" --nonce "$NONCE" | awk '{print $NF}')

HASH=0x$(printf 'blockcert napay dev check' | sha256sum | cut -d' ' -f1)
TX=$(cast send "$REGISTRY" "certify(bytes32)" "$HASH" --rpc-url $RPC --private-key "$KEY" \
  --legacy --gas-price 0 --json | sed -n 's/.*"transactionHash":"\(0x[0-9a-f]*\)".*/\1/p')

echo "REGISTRY=$REGISTRY"
echo "CERTIFIER=$DEPLOYER"
echo "TEST_HASH=${HASH#0x}"
echo "TEST_TX=$TX"
echo "isCertified: $(cast call "$REGISTRY" "isCertified(bytes32,address)(bool)" "$HASH" "$DEPLOYER" --rpc-url $RPC)"
