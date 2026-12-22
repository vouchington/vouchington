#!/usr/bin/env bash
# Samples the EXPLAIN database once a second while the scenarios run, so a statement that stalls
# until the statement_timeout (#7415) names its wait event, blockers and ungranted locks. It reuses
# ci/backend-unit-pg-waits.sql, the sampler of the backend unit tests, and reports a row only for a
# blocked or blocking backend or one statement running 5 seconds or longer.
#   start: begin sampling in the background; the step returns at once.
#   stop:  end sampling and print one summary line (sampler alive, passes, rows, first psql error).
#          The rows are printed only when the job failed, and saved with the results.
# The sampler never touches the scenarios' connections, so it changes neither their timing nor
# their result.
set -uo pipefail
directory="$RUNNER_TEMP/explain-pg-waits"
log="$directory/samples.txt"
errors="$directory/errors.txt"
passes="$directory/passes.txt"
case "${1:-}" in
  start)
    mkdir -p "$directory"
    : >"$log" && : >"$errors" && : >"$passes"
    if ! command -v psql >/dev/null 2>&1; then
      echo '::warning title=PostgreSQL wait sampler disabled::psql is not installed on this runner, so no waits are recorded'
      exit 0
    fi
    # setsid gives the loop its own process group, so stop can kill the sleep with it. Each pass
    # appends a line to passes, so stop can show that the loop ran; psql's errors go to errors.
    # Keep local table names when the shard never needs an exclusive seed for FILE_COPY. The copy
    # locks the seed database, so a sampler that connects to it records nothing until it ends.
    case "${EXPLAIN_SHARD:-}" in
      posts-moderation|notifications-memberships|partition|hn-scale)
        sampling_url="$DATABASE_URL" ;;
      *) sampling_url="${DATABASE_URL%/*}/template1" ;;
    esac
    # The child shell expands its positional arguments.
    # shellcheck disable=SC2016
    setsid bash -c '
      while :; do
        PGAPPNAME=ci-pg-wait-sampler PGCONNECT_TIMEOUT=3 PGOPTIONS="-c statement_timeout=3000" \
          psql "$4" -X -At -F "|" -v slow_ms=5000 -f ci/backend-unit-pg-waits.sql 2>>"$3" |
          sed -u "s/^/[explain-pg-waits] /" >>"$1"
        echo . >>"$2"
        sleep 1
      done' _ "$log" "$passes" "$errors" "$sampling_url" </dev/null >/dev/null 2>&1 &
    echo $! >"$directory/pid"
    ;;
  stop)
    alive=no
    if [[ -r "$directory/pid" ]]; then
      pid=$(cat "$directory/pid")
      if kill -0 "$pid" 2>/dev/null; then alive=yes; fi
      kill -- "-$pid" 2>/dev/null || true
    fi
    summary="[explain-pg-waits] sampler: pid alive=$alive, sample passes=$(wc -l <"$passes" 2>/dev/null || echo 0), rows=$(wc -l <"$log" 2>/dev/null || echo 0)"
    if [[ -s "$errors" ]]; then
      summary="$summary, first psql error: $(head -n 1 "$errors")"
    fi
    echo "$summary"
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
