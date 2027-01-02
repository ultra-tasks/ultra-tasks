#!/bin/bash
# Prepares the virtual machine that build.sh copies for each build. Run once, and
# again after a runner update. See docs/release-and-publishing.md.
set -euo pipefail
cd "$(dirname "$0")"
source ./common.sh

# Pinned: a changed image or runner must be reviewed, not picked up silently.
IMAGE=ghcr.io/cirruslabs/macos-sequoia-base@sha256:9221c8e58f8c16d20571fd17ea6ede7655cfb0256a9a5efc947bf81280949738
RUNNER_VERSION=2.339.1
RUNNER_SHA256=7858ee3f0b31047857e4d2a5ab1858ac57dc585152033cc3c806434376826962
TART_VERSION=2.43.0
TART_SHA256=5816bc7d7c292bea1255a0f6a394d3765b07fe776ed899cf8e8de4459a2c1411

mkdir -p "$BUILDER_HOME/dl-tart" "$BUILDER_HOME/dl-runner" "$TART_HOME"
runner="$BUILDER_HOME/dl-runner/actions-runner-osx-arm64-$RUNNER_VERSION.tar.gz"
if [ ! -x "$TART" ]; then
  curl -fsSL -o "$BUILDER_HOME/dl-tart/tart.tar.gz" "https://github.com/openai/tart/releases/download/$TART_VERSION/tart.tar.gz"
  echo "$TART_SHA256  $BUILDER_HOME/dl-tart/tart.tar.gz" | shasum -a 256 -c -
  tar -xzf "$BUILDER_HOME/dl-tart/tart.tar.gz" -C "$BUILDER_HOME/dl-tart"
fi
[ -f "$runner" ] || curl -fsSL -o "$runner" "https://github.com/actions/runner/releases/download/v$RUNNER_VERSION/${runner##*/}"
echo "$RUNNER_SHA256  $runner" | shasum -a 256 -c -

"$TART" list --quiet | grep -Fxq "$READY_VM" && die "$READY_VM exists; delete it first to rebuild it"
"$TART" clone "$IMAGE" "$READY_VM"
"$TART" set "$READY_VM" --cpu 6 --memory 10240 --disk-size 110
boot_vm "$READY_VM" --dir="runner:$BUILDER_HOME/dl-runner:ro"
"$TART" exec "$READY_VM" bash -lc '
  set -euo pipefail
  mkdir -p ~/actions-runner
  tar -xzf "/Volumes/My Shared Files/runner/$1" -C ~/actions-runner
  command -v rustup > /dev/null || curl --proto "=https" --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal
  xcode-select -p
  jq --version
  # The image grows its volume to the disk size when it starts.
  df -h /System/Volumes/Data
' _ "${runner##*/}"
"$TART" stop "$READY_VM"
echo "Ready. Start a build with tools/mac-builder/build.sh"
