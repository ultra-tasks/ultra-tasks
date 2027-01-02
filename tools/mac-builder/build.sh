#!/bin/bash
# Runs the Mac job of one release workflow in a throwaway virtual machine on this Mac.
#   tools/mac-builder/build.sh desktop-release.yml main -f publish_release=false
#   tools/mac-builder/build.sh tauri-release-candidate.yml main -f sign_macos=true
#
# The repository is public, so a pull request could ask for any machine whose label it
# knows. The label is therefore random, used once, and only visible to repository
# admins until our own job has claimed the machine. Keep that order when editing.
set -euo pipefail
cd "$(dirname "$0")"
source ./common.sh

workflow="${1:-}"
ref="${2:-}"
case "$workflow" in
  desktop-release.yml | tauri-release-candidate.yml) ;;
  *) die "usage: build.sh desktop-release.yml|tauri-release-candidate.yml <branch> [-f input=value ...]" ;;
esac
[ -n "$ref" ] || die "name the branch to build"
shift 2

"$TART" list --quiet | grep -Fxq "$READY_VM" || die "run setup.sh first"
[ "$(df -g "$BUILDER_HOME" | awk 'NR==2 {print $4}')" -ge 40 ] || die "less than 40 GB free"

label="ultra-mac-$(openssl rand -hex 8)"
runner_id=
cleanup() {
  status=$?
  trap - EXIT
  # A finished one-job machine has already removed itself, so a 404 is normal.
  [ -z "$runner_id" ] || gh api -X DELETE "repos/$REPO/actions/runners/$runner_id" > /dev/null 2>&1 || true
  "$TART" stop "$label" > /dev/null 2>&1 || true
  "$TART" delete "$label" > /dev/null 2>&1 || true
  rm -f "$BUILDER_HOME/$label.log"
  if "$TART" list --quiet | grep -Fxq "$label"; then echo "warning: $label was not deleted" >&2; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "Starting a fresh virtual machine"
"$TART" clone "$READY_VM" "$label"
boot_vm "$label"

registration=$(gh api -X POST "repos/$REPO/actions/runners/generate-jitconfig" \
  -f name="$label" -F runner_group_id=1 -f "labels[]=$label" -f work_folder=_work)
runner_id=$(jq -r .runner.id <<< "$registration")
# A general label such as self-hosted would let any pull request reach this Mac.
jq -e --arg label "$label" '[.runner.labels[].name] == [$label]' <<< "$registration" > /dev/null ||
  die "GitHub gave the machine labels other than its random one"

# Takes one job, then exits. The configuration goes in through stdin, not the process
# list. It runs detached, so a dropped connection to the virtual machine cannot end a build.
jq -r .encoded_jit_config <<< "$registration" |
  "$TART" exec -i "$label" bash -lc 'read -r config; cd ~/actions-runner
    ACTIONS_RUNNER_INPUT_JITCONFIG="$config" nohup ./run.sh > ~/runner.log 2>&1 < /dev/null &'
unset registration

runner_state() { gh api "repos/$REPO/actions/runners/$runner_id" --jq "$1" 2> /dev/null || true; }
# Empty when the virtual machine did not answer, which says nothing about the build.
runner_process() {
  "$TART" exec "$label" bash -c 'pgrep -f Runner.Listener > /dev/null && echo running || echo ended' 2> /dev/null || true
}
runner_log() { "$TART" exec "$label" tail -n 20 /Users/admin/runner.log >&2 || true; }

for _ in $(seq 45); do
  [ "$(runner_state .status)" = online ] && break
  sleep 2
done
[ "$(runner_state .status)" = online ] || { runner_log; die "the machine did not connect to GitHub"; }

gh workflow run "$workflow" -R "$REPO" --ref "$ref" "$@" -f own_mac_label="$label"
echo "Build started: https://github.com/$REPO/actions/workflows/$workflow"
for _ in $(seq 60); do
  [ "$(runner_state .busy)" = true ] && break
  sleep 5
done
[ "$(runner_state .busy)" = true ] || { runner_log; die "no job arrived within 5 minutes; cancel the run on GitHub"; }
echo "The Mac job is running in the virtual machine"

while [ "$(runner_process)" != ended ]; do
  kill -0 "$vm_pid" 2> /dev/null || die "the virtual machine stopped; cancel the run on GitHub"
  sleep 15
done
runner_log
echo "The Mac job has ended. Check its result on GitHub."
