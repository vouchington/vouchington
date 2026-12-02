#!/usr/bin/env bash
set -o pipefail
resource_prefix='[backend-unit-resources]'
postgres_wait_prefix='[backend-unit-pg-waits]'
pressure_prefix='[backend-unit-pressure]'
prefix_lines() {
  while IFS= read -r line || [ -n "$line" ]; do
    printf '%s %s\n' "$1" "$line"
  done
}
sample_runner_resources() {
  {
    date -u +%Y-%m-%dT%H:%M:%SZ
    free -m
    df -h "$GITHUB_WORKSPACE"
    df -h -t tmpfs
    # head closes the pipe, so ps exits on SIGPIPE. That is not a sample failure.
    ps -eo pid,rss,pmem,comm --sort=-rss | head -n 15 || true
  } 2>&1 | prefix_lines "$resource_prefix"
}
# Prints a row only for a blocked or blocking backend, or one statement running 1.5s or longer.
sample_postgres_waits() {
  command -v psql >/dev/null 2>&1 || return 0
  PGAPPNAME=ci-pg-wait-sampler PGCONNECT_TIMEOUT=3 PGOPTIONS='-c statement_timeout=3000' \
    psql "$DATABASE_URL" -X -At -F '|' -f ci/backend-unit-pg-waits.sql 2>/dev/null |
    prefix_lines "$postgres_wait_prefix"
}
# vmstat columns end in us sy id wa st (user, system, idle, iowait, hypervisor steal).
sample_runner_pressure() {
  {
    date -u +%H:%M:%S
    vmstat 1 2 | tail -n 1
    for resource in cpu io memory; do
      if [ -r "/proc/pressure/$resource" ]; then
        printf '%s %s\n' "$resource" "$(head -n 1 "/proc/pressure/$resource")"
      fi
    done
  } 2>&1 | tr '\n' ' ' | prefix_lines "$pressure_prefix"
}
# Runs once, shortly before the step timeout kills this shell. The run is then
# stuck or only slow; the log names unfinished files with their running time, the
# slowest finished files, and the largest processes.
dump_deadline_state() {
  printf '[backend-unit-deadline] step deadline in 60s\n'
  node ci/backend-unit-unfinished-files.mts "$VITEST_FILE_PROGRESS_FILE" || true
  { ps -eo pid,rss,pmem,etime,args --sort=-rss | head -n 15 || true; } 2>&1 |
    prefix_lines '[backend-unit-deadline] ps'
}
sampler_pids=
start_deadline_dump() {
  (
    set +e
    set +o pipefail
    sleep_pid=
    # TERM can arrive after sleep starts but before sleep_pid=$! records it.
    # child_pid is assigned by the loop when the trap runs.
    # shellcheck disable=SC2154
    trap 'for child_pid in $(jobs -pr); do kill "$child_pid" 2>/dev/null || true; wait "$child_pid" 2>/dev/null || true; done; exit 0' TERM INT
    sleep "$DEADLINE_DUMP_AFTER_SECONDS" &
    sleep_pid=$!
    wait "${sleep_pid}" && dump_deadline_state
  ) &
  sampler_pids="${sampler_pids} $!"
}
start_sampler() {
  (
    set +e
    set +o pipefail
    sleep_pid=
    # child_pid is assigned by the loop when the trap runs.
    # shellcheck disable=SC2154
    trap 'for child_pid in $(jobs -pr); do kill "$child_pid" 2>/dev/null || true; wait "$child_pid" 2>/dev/null || true; done; exit 0' TERM INT
    while true; do
      "$1"
      sleep "$2" &
      sleep_pid=$!
      wait "${sleep_pid}"
      sleep_pid=
    done
  ) &
  sampler_pids="${sampler_pids} $!"
}
stop_samplers() {
  # TERM hits each sampler shell, which stops its sleep child before exiting.
  for sampler_pid in ${sampler_pids}; do
    kill -TERM "${sampler_pid}" 2>/dev/null || true
  done
  for sampler_pid in ${sampler_pids}; do
    wait "${sampler_pid}" 2>/dev/null || true
  done
  return 0
}
trap stop_samplers EXIT
start_deadline_dump
if [ "$VITEST_DIAGNOSTICS" = 1 ]; then
  start_sampler sample_runner_resources 15
  start_sampler sample_postgres_waits 0.5
  start_sampler sample_runner_pressure 2
fi
# The shard hit collector reads every query-profile line from the tee'd file. The console shows
# them only for diagnostics=1, so a failure stays readable; sed -u keeps the stream unbuffered.
console_filter() {
  if [ "$VITEST_DIAGNOSTICS" = 1 ]; then
    cat
  else
    sed -u -e '/^\[pg-request-profile\] /d' -e '/^{"kind":"pg-worker-profile"/d'
  fi
}
# Keep the native override out of this run so the AI usage DDL project can set its own budget.
vitest_workers=$(node --input-type=module --eval '
  import { parseVitestMaxWorkers } from "./test-helpers/vitest-config/environment.mts"
  console.log(parseVitestMaxWorkers(process.env.VITEST_MAX_WORKERS))
')
# CI_SHARD_FILES is this shard's timing-balanced test file list from ci/vitest/shard-files.mts; it is
# empty when the recorded timings are missing or stale, and the shard then runs --shard=i/n.
if [ -n "${CI_SHARD_FILES:-}" ]; then
  read -r -a shard_args <<<"$CI_SHARD_FILES"
else
  shard_args=(--shard "$CI_SHARD")
fi
vitest_status=0
(
  unset VITEST_MAX_WORKERS
  export VITEST_BACKEND_MAX_WORKERS="$vitest_workers"
  export VITEST_AI_USAGE_DDL_MAX_WORKERS=1
  pnpm exec ./ci/with-node-test-options vitest run --bail=3 --project backend/analytics-integration --project backend-data-stores --project backend-ai-usage-monthly-ddl --project backend-partition-retirement --project backend-review-dispute-retirement --project backend-held-rebuild-retirement --project backend-membership-history-retirement --project backend-platform-stats-cache --project backend-mocks --project backend-migration-initializers --project backend-real-glide-mq "${shard_args[@]}"
) 2>&1 | tee backend-unit-output.log | console_filter || vitest_status=$?
# Fails the shard when the tests left state their rules forbid (ci/backend-leak-check.sql) and names
# the files whose per-file snapshots saw it appear. Runs after a failed run too: the leaker is often
# why a later test failed. It reads this shard's own database after every fork has exited.
check_database_leaks() {
  local rows leaks
  if ! rows=$(PGAPPNAME=ci-backend-leak-check PGCONNECT_TIMEOUT=10 psql "$DATABASE_URL" -X -At -F '|' \
    -v ON_ERROR_STOP=1 -f ci/backend-leak-check.sql); then
    echo '::error::Backend leak check could not query the database'
    return 1
  fi
  # posts_after_2200 and open_legal_holds are report-only until #7331 fixes the helpers and files
  # that leave them behind and makes both kinds fail; every other kind fails the shard now.
  leaks=$(printf '%s\n' "$rows" | awk -F '|' '$2 > 0 && $1 != "posts_after_2200" && $1 != "open_legal_holds" { printf "%s=%s ", $1, $2 }')
  backlog=$(printf '%s\n' "$rows" | awk -F '|' '$2 > 0 && ($1 == "posts_after_2200" || $1 == "open_legal_holds") { printf "%s=%s ", $1, $2 }')
  [ -z "$leaks$backlog" ] && return 0
  if [ -n "$backlog" ]; then
    echo "::warning::Backend tests left rows that #7331 will make fail: ${backlog}"
  fi
  echo 'Suspect files (their own snapshot saw the rows appear; a file running in parallel can also show):'
  grep -h '^\[backend-leak-suspect\]' backend-unit-output.log || echo '  none recorded'
  [ -z "$leaks" ] && return 0
  echo "::error::Backend tests left forbidden rows in the shared database: ${leaks}"
  return 1
}
leak_status=0
check_database_leaks || leak_status=$?
if [ "$vitest_status" -ne 0 ]; then exit "$vitest_status"; fi
if [ "$leak_status" -ne 0 ]; then exit "$leak_status"; fi
node backend/test-helpers/api/request-query-profile-stale.mts --collect \
  "$CI_SHARD" backend-unit-output.log "$REQUEST_QUERY_PROFILE_HITS_FILE"
