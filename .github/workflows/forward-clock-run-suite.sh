#!/usr/bin/env bash
set -euo pipefail

# Runs one suite shard with the process clock shifted OFFSET_DAYS ahead through libfaketime. The
# database server runs its own shifted clock, and the migration runs under the same shift.
# There is no --bail: the run exists to list every test that breaks, not the first three.
: "${JOB:?}"
: "${OFFSET_DAYS:?}"
: "${CI_SHARD:?}"

sudo apt-get update -qq
sudo apt-get install -y -qq --no-install-recommends libfaketime
faketime_lib="$(dpkg -L libfaketime | grep '/libfaketime.so.1$' | head -n 1)"
test -n "$faketime_lib"

export LD_PRELOAD="$faketime_lib"
export FAKETIME="+${OFFSET_DAYS}d"
export FAKETIME_DONT_FAKE_MONOTONIC=1

# The migration runs under the shifted clock too: monthly partitions cover the months around the
# migration time, so a database migrated at the real date has none for the shifted one.
if [ "$JOB" != test-backend-modules ]; then
  # The same preparation as prepare-postgres.yml, minus its checks and dump.
  (cd backend && ENVIRONMENT=staging node data-stores/psql/migrate.mts)
  # The regular run restores a dump and analyzes it; a freshly migrated schema has no statistics.
  docker exec voucha-forward-clock-postgres psql -U postgres --no-psqlrc --set=ON_ERROR_STOP=1 --command=ANALYZE
fi

export VITEST_CI_REPORTERS=run
if [ "$JOB" = test-backend-modules ]; then
  exec node ci/forward-clock.mts modules "${VITEST_JUNIT_OUTPUT_FILE%.xml}"
fi

if [ "$JOB" = test-web-api ]; then
  # Keep launcher failures visible even when the tests in the report all passed.
  status=0
  bun --no-env-file test-helpers/bun-test/run.mts web-api --forward-clock --junit "$VITEST_JUNIT_OUTPUT_FILE" || status=$?
  test -s "$VITEST_JUNIT_OUTPUT_FILE"
  if [ "$status" != 0 ]; then
    touch "$VITEST_JUNIT_OUTPUT_FILE.failed"
  fi
  exit "$status"
fi

if [ "$CI_SHARD" = budget ]; then
  # Run every budget file even after a test failure. Publish the completed reports before
  # propagating either a missing report or a failure during setup or teardown.
  project=backend-platform-stats-cache
  files=$(node test-helpers/bun-test/platform-stats.mts --list)
  test -n "$files"
  mapfile -t budget_files <<<"$files"
  mkdir -p coverage-bun
  status=0
  node test-helpers/bun-test/platform-stats.mts --batch "coverage-bun/$project" --workers 1 || status=$?
  export VITEST_TIMINGS_REPORT_FILE="coverage-bun/$project/timings.json"
  export VITEST_COVERAGE_ENABLED=false
  python3 "$GITHUB_WORKSPACE/.github/workflows/backend-unit/merge.py" 0 "$project" "${budget_files[@]}" || status=$?
  # A partial merge can contain only passing cases. Keep it visible alongside other failures.
  if [ "$status" != 0 ] && [ -f "$VITEST_JUNIT_OUTPUT_FILE" ]; then
    touch "$VITEST_JUNIT_OUTPUT_FILE.failed"
  fi
  exit "$status"
fi

read -r -a project_args <<<"$(node ci/forward-clock.mts project-args "$JOB")"
shard_args=()
case "$CI_SHARD" in
  1/1) ;;
  *) shard_args=(--shard "$CI_SHARD") ;;
esac

if [ "$JOB" = test-backend-unit ]; then
  # Same worker split the regular backend-unit run uses.
  export VITEST_BACKEND_MAX_WORKERS=3
  unset VITEST_MAX_WORKERS
fi

# Date.now() reads the shifted CLOCK_REALTIME; the monotonic clock stays real so timers and
# timeouts keep their real duration. The preload is exported above, before the migration.
pnpm exec ./ci/with-node-test-options vitest run "${project_args[@]}" --config ci/forward-clock.vitest.config.mts "${shard_args[@]+"${shard_args[@]}"}"
