#!/bin/sh
# End-to-end check on a throwaway local chain with london rules (like the POA TTS chain):
# deploy with the Deploy script, certify a hash, read it back.
# Uses anvil's well-known dev key #0 (no real funds). Run: scripts/forge.sh "sh script/check-london.sh"
set -eu

RPC=http://127.0.0.1:8545
KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
ADDR=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
HASH=0x$(printf 'blockcert london check' | sha256sum | cut -d' ' -f1)

anvil --hardfork london --chain-id 2118 --silent &
ANVIL=$!
trap 'kill $ANVIL' EXIT
sleep 2

echo "== deploy (london bytecode)"
REGISTRY_OWNER=$ADDR forge script script/Deploy.s.sol --rpc-url $RPC --private-key $KEY --broadcast --legacy 2>&1 | grep -E "chainId|registry|owner|ONCHAIN EXECUTION COMPLETE"
REGISTRY=$(cast compute-address $ADDR --nonce 0 | awk '{print $NF}')

echo "== certify $HASH"
cast send $REGISTRY "certify(bytes32)" $HASH --rpc-url $RPC --private-key $KEY --legacy | grep -E "^status"
echo "isCertified: $(cast call $REGISTRY "isCertified(bytes32,address)(bool)" $HASH $ADDR --rpc-url $RPC)"
echo "certificationId: $(cast call $REGISTRY "certificationIdByHashAndCertifier(bytes32,address)(uint256)" $HASH $ADDR --rpc-url $RPC)"

echo "== control: default EVM (shanghai+) bytecode on the same london chain"
if FOUNDRY_EVM_VERSION=cancun FOUNDRY_OUT=out-cancun FOUNDRY_CACHE_PATH=cache-cancun \
  REGISTRY_OWNER=$ADDR forge script script/Deploy.s.sol --rpc-url $RPC --private-key $KEY --broadcast --legacy >/work/control.log 2>&1; then
  echo "control: UNEXPECTED success"
  exit 1
else
  echo "control: rejected as expected ($(grep -o -m1 "Transaction Failure" /work/control.log || echo "see control.log"))"
fi
rm -rf out-cancun cache-cancun control.log
