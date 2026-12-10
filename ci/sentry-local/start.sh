#!/usr/bin/env bash
set -euo pipefail

case "$RUNNER_ARCH" in
  X64)
    arch=x64
    checksum=f15803939b6fee8496fc5673988d2104af845f328da5244beed61c8b75ba2ec5
    ;;
  ARM64)
    arch=arm64
    checksum=15da331a11738e51f0347b4a387300372b31330ac824b3ce281b6693fe0a2692
    ;;
  *) echo '::error::Unsupported runner architecture for Sentry Local'; exit 1 ;;
esac

state=$(mktemp -d "$RUNNER_TEMP/sentry-local.XXXXXX")
curl --fail --silent --show-error --location --connect-timeout 5 --max-time 25 \
  "https://github.com/getsentry/cli/releases/download/0.45.0/sentry-linux-$arch.gz" \
  --output "$state/sentry.gz"
printf '%s  %s\n' "$checksum" "$state/sentry.gz" | sha256sum --check
gzip --decompress "$state/sentry.gz"
chmod +x "$state/sentry"

# Playwright reserves the receiver's port alongside the app ports. Backend shards allocate here.
port=${SENTRY_LOCAL_PORT:-}
if [ -z "$port" ]; then
  port=$(python3 node_modules/vouchington-tooling/scripts/allocate-browser-safe-ports.py 1)
fi
SENTRY_CONFIG_DIR="$state" nohup "$state/sentry" local serve \
  --host 127.0.0.1 --port "$port" --filter error --format json \
  > "$state/events.ndjson" 2> "$state/receiver.log" < /dev/null &
receiver_pid=$!
trap 'kill "$receiver_pid" 2>/dev/null || true' EXIT
printf '%s\n' "$receiver_pid" > "$state/pid"

# Poll only for startup. The report separately proves that the app SDK can send an envelope.
curl --fail --silent --show-error --retry 10 --retry-connrefused --retry-delay 1 \
  --retry-max-time 12 --max-time 2 "http://127.0.0.1:$port/health" || {
  readiness_status=$?
  tail -n 20 "$state/receiver.log" >&2 || true
  exit "$readiness_status"
}
{
  printf 'state=%s\n' "$state"
  printf 'dsn=http://vouchaci@127.0.0.1:%s/1\n' "$port"
} >> "$GITHUB_OUTPUT"
trap - EXIT
