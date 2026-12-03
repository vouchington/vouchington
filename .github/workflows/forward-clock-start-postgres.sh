#!/usr/bin/env bash
set -euo pipefail

# Starts the pinned test PostgreSQL image with its clock shifted OFFSET_DAYS ahead, so `now()` and
# every `expires_at > CURRENT_TIMESTAMP` check agrees with the shifted test process. A `services:`
# entry cannot do this: the image has no libfaketime, and a service takes no entrypoint override.
# libfaketime comes from the image's own apt, not the runner's, so it matches the image's glibc.
# The entrypoint drops to the postgres user (gosu) before preloading, because the semaphore
# libfaketime creates as root is not readable by the postgres user.
: "${OFFSET_DAYS:?}"
: "${POSTGRES_IMAGE:?}"
container=voucha-forward-clock-postgres

# libfaketime's wrappers around epoll_wait and the sleep calls swallow the signal behind
# statement_timeout, lock_timeout and deadlock_timeout once the offset is non-zero, so a
# waiting backend is never cancelled. This shim is preloaded first and passes those calls to the
# kernel; it uses only raw syscalls, so a build on the runner runs against the image's glibc.
shim_dir="$(mktemp -d)"
gcc -shared -fPIC -O2 -Wall -Werror -o "$shim_dir/raw-waits.so" \
  "$(dirname "${BASH_SOURCE[0]}")/forward-clock-raw-waits.c"

timeout --kill-after=2s 90s docker pull "$POSTGRES_IMAGE"
docker run --pull=never -d --name "$container" -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql:rw,size=1g \
  -v "$shim_dir/raw-waits.so:/opt/forward-clock/raw-waits.so:ro" \
  -e POSTGRES_USER=postgres -e POSTGRES_DB=postgres -e POSTGRES_HOST_AUTH_METHOD=trust \
  -e FAKETIME="+${OFFSET_DAYS}d" \
  --entrypoint bash "$POSTGRES_IMAGE" -c '
    apt-get update -qq >/dev/null
    apt-get install -y -qq --no-install-recommends libfaketime >/dev/null
    lib="$(dpkg -L libfaketime | grep "/libfaketime.so.1$" | head -n 1)"
    chown postgres:postgres /var/lib/postgresql
    exec gosu postgres env LD_PRELOAD="/opt/forward-clock/raw-waits.so:$lib" FAKETIME_DONT_FAKE_MONOTONIC=1 \
      docker-entrypoint.sh postgres -c max_connections=300 \
        -c log_min_messages=error -c autovacuum_naptime=1s -c autovacuum_analyze_threshold=0 \
        -c autovacuum_analyze_scale_factor=0 -c log_lock_waits=on -c log_min_error_statement=error \
        -c log_line_prefix=%m_pid%p_app%a_xid%x_ \
        -c fsync=off -c synchronous_commit=off -c full_page_writes=off
  ' >/dev/null

# The settings after max_connections mirror the regular backend-unit service: the lock-observation
# test helpers need log_lock_waits, and the rest keep planner statistics fresh as tests grow tables.
# The image installs faketime and initializes a cluster before it accepts TCP, so wait for a
# local process to answer; the container cannot emit an event for it.
# shellcheck disable=SC2016 # $0 is the container name handed to the inner shell.
ready_command='until docker exec "$0" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do sleep 1; done'
if ! timeout 150 bash -c "$ready_command" "$container"; then
  echo "::error::Clock-shifted PostgreSQL did not accept connections within 150s"
  docker logs "$container" 2>&1 || true
  exit 1
fi

port="$(docker port "$container" 5432/tcp | head -n 1 | sed 's/.*://')"
if ! [[ "$port" =~ ^[0-9]+$ ]]; then
  echo "::error::Could not resolve the published PostgreSQL host port"
  exit 1
fi
echo "DATABASE_URL=postgres://postgres@127.0.0.1:${port}/postgres" >> "$GITHUB_ENV"

# Fails the job when the server clock is not shifted, so a silent no-op cannot pass as a clean run.
server_epoch="$(docker exec "$container" psql -U postgres -At --no-psqlrc -c 'SELECT floor(extract(epoch FROM now()))')"
runner_epoch="$(date -u +%s)"
if [ $((server_epoch - runner_epoch)) -lt $((OFFSET_DAYS * 86400 - 3600)) ]; then
  echo "::error::PostgreSQL clock is not ${OFFSET_DAYS} days ahead of the runner (server ${server_epoch}, runner ${runner_epoch})"
  exit 1
fi

# Fails the job when a statement timeout does not fire, which is how the shifted clock broke every
# lock-wait test. pg_sleep(8) must be cancelled by a 1s timeout instead of running to its end.
if docker exec "$container" psql -U postgres --no-psqlrc -c "SET statement_timeout = 1000" -c "SELECT pg_sleep(8)" >/dev/null 2>&1; then
  echo "::error::PostgreSQL statement_timeout did not cancel a statement under the shifted clock"
  exit 1
fi
