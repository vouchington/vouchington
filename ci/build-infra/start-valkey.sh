#!/usr/bin/env bash
set -euo pipefail

# Callers give this step 2 minutes (`timeout-minutes: 2` on each `uses: ./.github/actions/start-valkey`
# step), and it normally finishes in under 10s. A slow GHCR window can stretch layer extraction past
# 50s (#5620), while Valkey answers PING within seconds once started, so the pull gets most of the
# budget: 90s pull + 2s kill grace + 20s readiness, 8s headroom.
pull_budget_seconds=90
# A pull that is not hung takes 4s to 9s. Both #7053 stalls were one request to ghcr.io that never
# answered, so waiting longer did not help: the first attempt is cut at 40s and the second gets the
# remaining 50s or so.
first_attempt_seconds=40

# Wall-clock time of each step, printed as one line and appended to the step summary, so the stall
# behind #7053 shows which step used the time. The EXIT trap also reports a failing step.
step_names=()
step_ms=()
current_step=""
current_start=0
now_us() { echo "${EPOCHREALTIME/./}"; }
begin_step() {
  current_step="$1"
  current_start="$(now_us)"
}
end_step() {
  step_names+=("$current_step")
  step_ms+=("$((($(now_us) - current_start) / 1000))")
  current_step=""
}
report_steps() {
  rm -f "${pull_stderr:-}"
  if [ -n "$current_step" ]; then
    current_step+=" (failed)"
    end_step
  fi
  local line="start-valkey timings:" i
  for i in "${!step_names[@]}"; do
    line+=" ${step_names[$i]}=${step_ms[$i]}ms"
  done
  echo "$line"
  {
    echo "### Start Valkey"
    echo "| Step | Duration (ms) |"
    echo "| --- | ---: |"
    for i in "${!step_names[@]}"; do
      echo "| ${step_names[$i]} | ${step_ms[$i]} |"
    done
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
}
trap report_steps EXIT

# `docker pull` downloads and extracts in one command, so this step is timed as a whole; the runner's
# per-line log timestamps on "Download complete" and "Pull complete" split the two for one layer.
# Retry once, for a pull that failed fast (for example a ghcr.io EOF) or that timed out (124, or 137
# after the kill grace: the #7053 stall). Layers the first attempt extracted stay in the daemon, so
# the second fetches only what is missing. The second attempt gets only what is left of the same
# budget, so two attempts never exceed the one-attempt worst case above.
# `docker pull` exits 1 for every failure, so the exit code carries no cause. A permanent registry
# answer (unauthorized, denied, manifest unknown, not found) repeats on a second attempt, so the
# pull's stderr is scanned for those and a match skips the retry. Stderr is replayed to the log.
permanent_pull_error='unauthorized|denied|manifest unknown|not found'
pull_stderr="$(mktemp)"
begin_step pull
pull_start=$SECONDS
for attempt in 1 2; do
  attempt_seconds=$((pull_budget_seconds - (SECONDS - pull_start)))
  if [ "$attempt" -eq 1 ]; then
    attempt_seconds=$first_attempt_seconds
  fi
  pull_status=0
  timeout --kill-after=2s "${attempt_seconds}s" docker pull "$VALKEY_IMAGE" 2> "$pull_stderr" || pull_status=$?
  cat "$pull_stderr" >&2
  if [ "$pull_status" -eq 0 ]; then
    break
  fi
  if [ "$attempt" -eq 2 ] || grep -qiE "$permanent_pull_error" "$pull_stderr" ||
    [ "$((pull_budget_seconds - (SECONDS - pull_start)))" -lt 10 ]; then
    echo "::error::docker pull failed on attempt ${attempt} with exit code ${pull_status}"
    exit "$pull_status"
  fi
  echo "::warning::docker pull attempt ${attempt} failed with exit code ${pull_status}; retrying once"
done
end_step

begin_step run
docker run --pull=never -d --name "$VALKEY_CONTAINER" -p 127.0.0.1::6379 --tmpfs /data:rw,size=64m \
  "$VALKEY_IMAGE" >/dev/null
end_step

# Valkey has no readiness event to wait on, so poll `valkey-cli ping` under a hard deadline.
begin_step readiness
# shellcheck disable=SC2016 # "$0" expands in the inner sh, not here.
readiness_command='until docker exec "$0" valkey-cli ping >/dev/null 2>&1; do sleep 0.5; done'
if ! timeout 20 sh -c "$readiness_command" "$VALKEY_CONTAINER"; then
  echo "::error::Valkey did not answer PING within 20s"
  docker logs "$VALKEY_CONTAINER" 2>&1 | grep -v 'info.cc:[0-9]*: Defined Info Field: ' || true
  exit 1
fi
end_step

# Disposable test instance on tmpfs: skip RDB snapshots (and their log lines).
begin_step config
docker exec "$VALKEY_CONTAINER" valkey-cli config set save '' >/dev/null
end_step

begin_step port
port="$(docker port "$VALKEY_CONTAINER" 6379/tcp | head -n 1 | sed 's/.*://')"
if ! [[ "$port" =~ ^[0-9]+$ ]]; then
  echo "::error::Could not resolve the published Valkey host port"
  exit 1
fi
end_step
echo "VALKEY_URL=redis://127.0.0.1:${port}" >> "$GITHUB_ENV"
echo "url=redis://127.0.0.1:${port}" >> "$GITHUB_OUTPUT"
