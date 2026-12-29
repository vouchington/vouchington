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
    psql "$DATABASE_URL" -X -At -F '|' -v slow_ms=1500 -f ci/backend-unit-pg-waits.sql 2>/dev/null |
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
if [[ ${MEASUREMENT:-normal} != normal ]]; then
  CI_SHARD_FILES=$(paste -sd" " .github/workflows/backend-unit/assignment.txt) || exit 1
  [[ $(echo "$CI_SHARD_FILES" | sha256sum) == "b00c99b357e37b7c8a85d4e9d6a9690ea49b8e7e9106622505af8968e5c4d8ad  -" ]] || exit 1
  echo "Measuring $MEASUREMENT $CI_SHARD"
  echo "$CI_SHARD_FILES" | sha256sum
  python3 ci/shard-sample.py "$$" &
  measurement_pid=$!
  trap 'touch .shard-ended; wait "$measurement_pid"; stop_samplers' EXIT
fi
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
# CI_BUDGET_SHARD is 1 when the first shard is reserved for the statement budget project, which then
# runs whole and nowhere else; the other shards split the other projects between them.
# CI_SHARD_FILES is this shard's timing-balanced test file list from ci/vitest/shard-files.mts. It is
# empty for the budget shard, and on the other shards when that script could not plan lists; they
# then use --shard, renumbered to skip a reserved budget shard.
shard_index="${CI_SHARD%/*}"
shard_total="${CI_SHARD#*/}"
if [ -n "${CI_SHARD_FILES:-}" ]; then
  read -r -a shard_args <<<"$CI_SHARD_FILES"
elif [ "${CI_BUDGET_SHARD:-0}" = 1 ]; then
  shard_args=(--shard "$((shard_index - 1))/$((shard_total - 1))")
else
  shard_args=(--shard "$CI_SHARD")
fi
vitest_status=0
(
  unset VITEST_MAX_WORKERS
  export VITEST_BACKEND_MAX_WORKERS="$vitest_workers"
  if [ "${CI_BUDGET_SHARD:-0}" = "$shard_index" ]; then
    pnpm exec ./ci/with-node-test-options vitest run --bail=3 --project backend-platform-stats-cache
  else
    # Both runners consume the same assignment. Do not start Vitest for a Bun-only list,
    # or Bun for an empty subset (it would run the whole project).
    declare -A native_files=()
    native_count=0
    for project in backend-real-glide-mq backend/analytics-integration backend-mocks backend-migration-initializers; do
      native_files[$project]=$(node "$GITHUB_WORKSPACE/ci/vitest/backend-bun.mts" "$project" "${shard_args[@]}") || exit 1
      read -r -a assigned <<<"${native_files[$project]}"
      native_count=$((native_count + ${#assigned[@]}))
    done
    mixed=0
    if [ -z "${CI_SHARD_FILES:-}" ] || [ "${#shard_args[@]}" -gt "$native_count" ]; then
      if [[ ${MEASUREMENT:-normal} != normal ]]; then
        stores=$(node ci/vitest/backend-bun.mts backend-data-stores "${shard_args[@]}") || exit 1
        read -r -a store_files <<<"$stores"
        echo "Measuring ${#store_files[@]} store files + $native_count native"
        (( ${#store_files[@]} + native_count == ${#shard_args[@]} )) || exit 1
      fi
      if [[ ${MEASUREMENT:-normal} == bun* ]]; then
        node test-helpers/bun-test/data-stores.mts --workers 3 --reports store-results "${store_files[@]}" || exit $?
        for ((offset=0;offset<${#store_files[@]};offset+=24)); do
          directory="store-results/$((offset/24+1))"
          project="batch-${directory##*/}"
          mkdir -p "coverage-bun/$project"
          cp "$directory/junit.xml" "$project.junit.xml"
          cp "$directory/lcov.info" "coverage-bun/$project/"
          python3 .github/workflows/backend-unit/merge.py "$mixed" "$project" "${store_files[@]:offset:24}" || exit 1
          mixed=1
        done
      else
        pnpm exec ./ci/with-node-test-options vitest run --bail=3 --project backend-data-stores "${shard_args[@]}" || exit $?
      fi
      mixed=1
    fi
    export VITEST_MAX_WORKERS="$vitest_workers"
    run_backend_bun() {
      # The last argument of each literal runner command is the project name.
      local project=${!#} status=0
      local -a files coverage_args=()
      read -r -a files <<<"${native_files[$project]}"
      if [ "${#files[@]}" -eq 0 ]; then return 0; fi
      if [ "$VITEST_COVERAGE_ENABLED" = true ]; then
        coverage_args=(--coverage-dir "coverage-bun/$project")
      fi
      "$@" --junit "${project//\//-}.junit.xml" "${coverage_args[@]}" "${files[@]}" || status=$?
      python3 "$GITHUB_WORKSPACE/.github/workflows/backend-unit/merge.py" "$mixed" "$project" "${files[@]}" || return 1
      mixed=1
      return "$status"
    }
    run_backend_bun bun --no-env-file test-helpers/bun-test/run.mts backend-real-glide-mq || exit $?
    run_backend_bun bun --no-env-file test-helpers/bun-test/run.mts backend/analytics-integration || exit $?
    run_backend_bun bun --no-env-file test-helpers/bun-test/run.mts backend-mocks || exit $?
    run_backend_bun bun --no-env-file test-helpers/bun-test/run.mts backend-migration-initializers || exit $?
  fi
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
  leaks=$(printf '%s\n' "$rows" | awk -F '|' '$2 > 0 { printf "%s=%s ", $1, $2 }')
  if [ -z "$leaks" ]; then
    echo 'Backend leak check passed'
    return 0
  fi
  echo 'Suspect files (their own snapshot saw the rows appear; a file running in parallel can also show):'
  grep -h '^\[backend-leak-suspect\]' backend-unit-output.log || echo '  none recorded'
  echo "::error::Backend tests left forbidden rows in the shared database: ${leaks}"
  return 1
}
leak_status=0
check_database_leaks || leak_status=$?
if [ "$vitest_status" -ne 0 ]; then exit "$vitest_status"; fi
if [ "$leak_status" -ne 0 ]; then exit "$leak_status"; fi
node backend/test-helpers/api/request-query-profile-stale.mts --collect \
  "$CI_SHARD" backend-unit-output.log "$REQUEST_QUERY_PROFILE_HITS_FILE"
