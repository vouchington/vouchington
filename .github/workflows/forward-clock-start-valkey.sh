#!/usr/bin/env bash
set -euo pipefail

# Starts the pinned test Valkey image with its clock shifted OFFSET_DAYS ahead. Tests store
# timestamps the process computed and let Lua scripts and expiries compare them with the server's
# own clock, so a server left on the real clock disagrees with the shifted process about what has
# expired. The setup mirrors forward-clock-start-postgres.sh: libfaketime from the image's apt, the
# raw-waits shim first so timers still fire, and a drop to the unprivileged user before preloading.
: "${OFFSET_DAYS:?}"
: "${VALKEY_IMAGE:?}"
container=voucha-valkey

shim_dir="$(mktemp -d)"
gcc -shared -fPIC -O2 -Wall -Werror -o "$shim_dir/raw-waits.so" \
  "$(dirname "${BASH_SOURCE[0]}")/forward-clock-raw-waits.c"

# The job's `services:` entry in forward-clock.yml already pulled the image, so it is local.
docker run --pull=never -d --name "$container" -p 127.0.0.1::6379 --tmpfs /data:rw,size=64m \
  -v "$shim_dir/raw-waits.so:/opt/forward-clock/raw-waits.so:ro" \
  -e FAKETIME="+${OFFSET_DAYS}d" \
  --entrypoint bash "$VALKEY_IMAGE" -c '
    apt-get update -qq >/dev/null
    apt-get install -y -qq --no-install-recommends libfaketime >/dev/null
    lib="$(dpkg -L libfaketime | grep "/libfaketime.so.1$" | head -n 1)"
    chown valkey /data
    exec setpriv --reuid=valkey --regid=valkey --clear-groups -- \
      env LD_PRELOAD="/opt/forward-clock/raw-waits.so:$lib" FAKETIME_DONT_FAKE_MONOTONIC=1 \
      bundle-docker-entrypoint.sh valkey-server
  ' >/dev/null

# The container installs libfaketime before the server starts, so wait for it to answer PING.
# shellcheck disable=SC2016 # $0 is the container name handed to the inner shell.
readiness_command='until docker exec "$0" valkey-cli ping >/dev/null 2>&1; do sleep 0.5; done'
if ! timeout 120 sh -c "$readiness_command" "$container"; then
  echo "::error::Clock-shifted Valkey did not answer PING within 120s"
  docker logs "$container" 2>&1 | grep -v 'info.cc:[0-9]*: Defined Info Field: ' || true
  exit 1
fi
docker exec "$container" valkey-cli config set save '' >/dev/null
port="$(docker port "$container" 6379/tcp | head -n 1 | sed 's/.*://')"
if ! [[ "$port" =~ ^[0-9]+$ ]]; then
  echo "::error::Could not resolve the published Valkey host port"
  exit 1
fi
echo "VALKEY_URL=redis://127.0.0.1:${port}" >> "$GITHUB_ENV"

# Fails the job when the server clock is not shifted, so a silent no-op cannot pass as a clean run.
server_epoch="$(docker exec "$container" valkey-cli TIME | head -n 1)"
runner_epoch="$(date -u +%s)"
if [ $((server_epoch - runner_epoch)) -lt $((OFFSET_DAYS * 86400 - 3600)) ]; then
  echo "::error::Valkey clock is not ${OFFSET_DAYS} days ahead of the runner (server ${server_epoch}, runner ${runner_epoch})"
  exit 1
fi

# Fails the job when key expiry does not fire under the shifted clock.
docker exec "$container" valkey-cli set forward-clock-probe 1 PX 300 >/dev/null
sleep 1
if [ "$(docker exec "$container" valkey-cli exists forward-clock-probe)" != 0 ]; then
  echo "::error::Valkey did not expire a 300ms key under the shifted clock"
  exit 1
fi
