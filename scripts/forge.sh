#!/usr/bin/env bash
# Runs Foundry (forge/cast/anvil) from the pinned official Docker image, in contracts/.
# Usage: scripts/forge.sh "forge test -vv"
# No host install. Secrets (keys) are never passed here: use an encrypted keystore (--account).
set -euo pipefail

IMAGE="ghcr.io/foundry-rs/foundry:v1.10.1@sha256:477ed6a2574fcec250633915433201994a92dc7476697cda02adf684d9b42092"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

exec docker run --rm \
  --user "$(id -u):$(id -g)" \
  --network "${FORGE_NETWORK:-bridge}" \
  -e HOME=/work/.foundry-home \
  -v "$ROOT/contracts:/work" \
  -w /work \
  "$IMAGE" "$@"
