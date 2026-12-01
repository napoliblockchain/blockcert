#!/usr/bin/env bash
# Runs Foundry (forge/cast/anvil) from the pinned official Docker image, in contracts/.
# Usage: scripts/forge.sh "forge test -vv"
# No host install. Secrets (keys, tokens) are never passed here: scripts read them from files in
# contracts/.foundry-home/ (git-ignored). Only the deploy settings below are passed through.
set -euo pipefail

IMAGE="ghcr.io/foundry-rs/foundry:v1.10.1@sha256:477ed6a2574fcec250633915433201994a92dc7476697cda02adf684d9b42092"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

exec docker run --rm \
  --user "$(id -u):$(id -g)" \
  --network "${FORGE_NETWORK:-bridge}" \
  -e HOME=/work/.foundry-home \
  -e BC_ENV -e REGISTRY_OWNER -e RPC_URL -e RPC_AUTH_FILE -e DEPLOYMENTS_DIR -e FORCE \
  -v "$ROOT/contracts:/work" \
  -w /work \
  "$IMAGE" "$@"
