#!/usr/bin/env bash
# Samples the EXPLAIN database once a second while the scenarios run, so a statement that stalls
# until the statement_timeout (#7415) names its wait event, blockers and ungranted locks. It reuses
# ci/backend-unit-pg-waits.sql, the sampler of the backend unit tests, and reports a row only for a
# blocked or blocking backend or one statement running 5 seconds or longer.
#   start: begin sampling in the background; the step returns at once.
#   stop:  end sampling. The rows are printed only when the job failed, and saved with the results.
# The sampler never touches the scenarios' connections, so it changes neither their timing nor
# their result.
set -uo pipefail
directory="$RUNNER_TEMP/explain-pg-waits"
log="$directory/samples.txt"
case "${1:-}" in
  start)
    mkdir -p "$directory"
    : >"$log"
    command -v psql >/dev/null 2>&1 || exit 0
    # setsid gives the loop its own process group, so stop can kill the sleep with it.
    setsid bash -c '
      while :; do
        PGAPPNAME=ci-pg-wait-sampler PGCONNECT_TIMEOUT=3 PGOPTIONS="-c statement_timeout=3000" \
          psql "$DATABASE_URL" -X -At -F "|" -v slow_ms=5000 -f ci/backend-unit-pg-waits.sql 2>/dev/null |
          sed -u "s/^/[explain-pg-waits] /" >>"$1"
        sleep 1
      done' _ "$log" </dev/null >/dev/null 2>&1 &
    echo $! >"$directory/pid"
    ;;
  stop)
    if [[ -r "$directory/pid" ]]; then
      kill -- "-$(cat "$directory/pid")" 2>/dev/null || true
    fi
    [[ -s "$log" ]] || exit 0
    mkdir -p backend/scripts/explain-analyze/output
    cp "$log" backend/scripts/explain-analyze/output/pg-waits.txt
    if [[ "${JOB_STATUS:-}" == failure ]]; then
      echo "::group::PostgreSQL waits sampled during the EXPLAIN run (at|role|pid|state|wait_type|wait_event|statement_s|transaction_s|blocked_by|waiting_for|query)"
      cat "$log"
      echo '::endgroup::'
    fi
    ;;
  *)
    echo "usage: $0 start | stop" >&2
    exit 2
    ;;
esac
