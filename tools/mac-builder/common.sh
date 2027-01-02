# Shared by setup.sh and build.sh.
REPO=ultra-tasks/ultra-tasks
BUILDER_HOME="${ULTRA_MAC_BUILDER_HOME:-$HOME/ultra-mac-builder}"
TART="$BUILDER_HOME/dl-tart/tart.app/Contents/MacOS/tart"
READY_VM=ultra-build-ready
export TART_HOME="$BUILDER_HOME/vms" TART_NO_AUTO_PRUNE=1

die() {
  echo "error: $1" >&2
  exit 1
}

# Starts a VM without a window, with any further `tart run` options, and waits until commands can run in it.
boot_vm() {
  caffeinate -i "$TART" run --no-graphics "${@:2}" "$1" > "$BUILDER_HOME/$1.log" 2>&1 &
  vm_pid=$!
  # The connection can drop while macOS is still starting, so wait until it holds.
  local held=0
  for _ in $(seq 90); do
    if "$TART" exec "$1" true 2> /dev/null; then held=$((held + 1)); else held=0; fi
    [ "$held" -ge 10 ] && return
    sleep 2
  done
  die "$1 did not start; see $BUILDER_HOME/$1.log"
}
