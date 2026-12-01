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
  node backend/test-helpers/prepare-ai-usage-date-partitions.mts
  # The regular run restores a dump and analyzes it; a freshly migrated schema has no statistics.
  docker exec voucha-forward-clock-postgres psql -U postgres --no-psqlrc --set=ON_ERROR_STOP=1 --command=ANALYZE
fi

read -r -a project_args <<<"$(node ci/forward-clock.mts project-args "$JOB")"
read -r -a exclude_args <<<"$(node ci/forward-clock.mts exclude-args)"
shard_args=()
if [ "$CI_SHARD" != 1/1 ]; then shard_args=(--shard "$CI_SHARD"); fi

export VITEST_CI_REPORTERS=run
if [ "$JOB" = test-backend-unit ]; then
  # Same worker split the regular backend-unit run uses.
  export VITEST_BACKEND_MAX_WORKERS=3
  export VITEST_AI_USAGE_DDL_MAX_WORKERS=1
  unset VITEST_MAX_WORKERS
fi

# Date.now() reads the shifted CLOCK_REALTIME; the monotonic clock stays real so timers and
# timeouts keep their real duration. The preload is exported above, before the migration.
pnpm exec ./ci/with-node-test-options vitest run "${project_args[@]}" "${exclude_args[@]}" "${shard_args[@]+"${shard_args[@]}"}"
