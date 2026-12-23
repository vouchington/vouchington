#!/usr/bin/env bash
# Hands the seed job's PostgreSQL data directory to each shard unchanged.
#   save: cleanly stop the seed's service container and archive its data directory, with the
#     large btree indexes left empty (explain-analyze-deferred-indexes.sql).
#   start: unpack the archive into a volume, start PostgreSQL on it and rebuild those indexes;
#     writes DATABASE_URL to a file.
#   export: append that DATABASE_URL to GITHUB_ENV. `start` may run in the background
#     (explain-analyze-background.sh) while other steps run, and a background process cannot write
#     GITHUB_ENV for a later step, so the step that waits for it calls `export`.
# A pg_dump restore rebuilt every heap and index, so page counts, index creation order and the
# visibility map differed from the seeded database, and near-tie plans flipped (run 42935086140).
# A copy of the stopped server keeps all of those, the cumulative statistics written at shutdown,
# and the postgresql.conf settings initdb wrote, so a shard plans like the seeded server. Rebuilt
# indexes keep their OIDs and their tables' statistics; only their pages are packed afresh.
set -euo pipefail
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
archive_dir="$RUNNER_TEMP/explain-seeded"
archive="$archive_dir/explain-seeded-pgdata.tar.zst"
data_root=/var/lib/postgresql
database_url_file="$archive_dir/database-url.env"

require_clean_shutdown() {
  local state
  state="$(docker run --rm --user postgres "$@" --entrypoint sh "$PG_IMAGE" \
    -c 'LC_ALL=C pg_controldata "$PGDATA"' | sed -n 's/^Database cluster state: *//p')"
  if [[ "$state" != 'shut down' ]]; then
    echo "::error::Seed PostgreSQL data directory has state '$state', expected 'shut down'"
    return 1
  fi
}

# Containerd retries interrupted reads, but a dropped connection can still fail the pull: a failed
# open before the first read (#8264), an EOF from a manifest or token request (#7053), or a reset
# (#5513). Retry those and timeouts before streaming into the volume. Every other error, such as a
# missing image, a refused login or a wrong digest, fails at once. Allow 105s for pulls and backoff
# in the 4-minute wait.
dropped_connection() {
  [[ "$1" == *'httpReadSeeker: failed open: failed to do request:'* || "$1" == *': EOF'* ||
    "$1" == *'unexpected EOF'* || "$1" == *'connection reset by peer'* ]]
}

pull_postgres() {
  local attempt output pull_status
  for attempt in 1 2 3; do
    if output="$(timeout 30 docker pull "$PG_IMAGE" 2>&1)"; then
      printf '%s\n' "$output" >&2
      return 0
    else
      pull_status=$?
    fi
    printf '%s\n' "$output" >&2
    # timeout returns 124 even when Docker only printed progress.
    if [[ "$attempt" == 3 ]] || { [[ "$pull_status" != 124 ]] && ! dropped_connection "$output"; }; then
      return 1
    fi
    echo "PostgreSQL image pull failed (attempt $attempt/3), retrying in $((5 * attempt))s" >&2
    sleep "$((5 * attempt))"
  done
}

case "${1:-}" in
  save)
    docker exec -i --user postgres "$POSTGRES_CONTAINER_ID" \
      psql -X -q -U postgres -d postgres <"$script_dir/explain-analyze-deferred-indexes.sql"
    # seed.mts already runs VACUUM (ANALYZE) on the seeded tables. A second, database-wide
    # vacuum changes existing plan gates on relations outside the seed's statistics contract.
    docker exec --user postgres "$POSTGRES_CONTAINER_ID" \
      psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres \
      -c 'CHECKPOINT'
    stop_started=$SECONDS
    # The image stops on SIGINT, a fast shutdown that writes a final checkpoint.
    docker stop --time 120 "$POSTGRES_CONTAINER_ID" >/dev/null
    require_clean_shutdown --volumes-from "$POSTGRES_CONTAINER_ID:ro"
    echo "Stopped PostgreSQL and checkpointed in $((SECONDS - stop_started))s"
    # A cleanly stopped server needs only the WAL holding its shutdown checkpoint. The other
    # ~1 GB of recycled segments hold stale bytes that were ~100 MB of the 278 MB archive, and a
    # slow runner could not download that within its budget (#8641). The checkpoint record can
    # cross into the next segment, so prune only when pg_waldump reads the whole record from the
    # checkpoint's segment alone; otherwise keep every segment.
    # $PGDATA expands inside the container.
    # shellcheck disable=SC2016
    docker run --rm --user postgres --volumes-from "$POSTGRES_CONTAINER_ID" --entrypoint sh "$PG_IMAGE" -c '
      set -eu
      control="$(LC_ALL=C pg_controldata "$PGDATA")"
      keep="$(printf "%s\n" "$control" | sed -n "s/^Latest checkpoint.s REDO WAL file: *//p")"
      location="$(printf "%s\n" "$control" | sed -n "s/^Latest checkpoint location: *//p")"
      [ -f "$PGDATA/pg_wal/$keep" ]
      probe="$(mktemp -d)"
      cp "$PGDATA/pg_wal/$keep" "$probe/"
      if pg_waldump --path "$probe" --start "$location" --limit 1 >/dev/null; then
        find "$PGDATA/pg_wal" -maxdepth 1 -type f -name "????????????????????????" ! -name "$keep" -delete
        echo "Kept WAL segment $keep, which holds the shutdown checkpoint at $location"
      else
        echo "The shutdown checkpoint at $location crosses segment $keep; keeping all WAL"
      fi
      rm -rf "$probe"
      # start rebuilds these indexes, so the archive carries each as an empty file.
      while read -r file; do
        [ -f "$PGDATA/$file" ]
        : >"$PGDATA/$file"
      done <"$PGDATA/explain-deferred-index-files"'
    require_clean_shutdown --volumes-from "$POSTGRES_CONTAINER_ID:ro"
    mkdir -p "$archive_dir"
    archive_started=$SECONDS
    # The tar stream goes directly to zstd. Skip Docker's second copy in the container log.
    # Level 9 makes the archive 8% smaller than level 3 for a few more seconds of compression.
    docker run --rm --log-driver none --volumes-from "$POSTGRES_CONTAINER_ID:ro" "$PG_IMAGE" \
      tar -C "$data_root" -cf - . | zstd -T0 -9 -q -o "$archive"
    echo "Archived the data directory in $((SECONDS - archive_started))s"
    ls -l "$archive"
    ;;
  start)
    started=$SECONDS
    stage() {
      echo "PostgreSQL +$((SECONDS - started))s: $1" >&2
    }
    stage "Pulling image"
    pull_postgres
    stage "Unpacking data directory"
    docker volume create explain-pgdata >/dev/null
    zstd -dc "$archive" | docker run --rm -i -v "explain-pgdata:$data_root" "$PG_IMAGE" \
      tar -C "$data_root" -xpf -
    stage "Checking for clean shutdown"
    require_clean_shutdown -v "explain-pgdata:$data_root:ro"
    rm -f "$archive"
    # The data directory exists, so the entrypoint skips initdb and starts the server.
    # Autovacuum stays on, as on the seeded server: scenario fixtures bulk-load tables whose
    # insert triggers rely on autoanalyze between batches. With it off, the agent moderation
    # retention load kept the seed's row estimate and timed out (run 42961618382).
    # The server is discarded with the job, so it skips fsync. CREATE DATABASE ... STRATEGY
    # FILE_COPY otherwise syncs each of the seed's ~5,000 files, and a slow runner disk pushed
    # that copy past its 90s statement timeout (run 50937197641).
    stage "Starting server"
    docker run -d --name explain-postgres -p 127.0.0.1::5432 -v "explain-pgdata:$data_root" \
      "$PG_IMAGE" postgres -c fsync=off >/dev/null
    stage "Waiting for server readiness"
    # $0 expands inside the bounded readiness command.
    # shellcheck disable=SC2016
    readiness_command='until docker exec "$0" pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1; do sleep 0.5; done'
    if ! timeout 60 sh -c "$readiness_command" explain-postgres; then
      echo "::error::PostgreSQL did not accept connections within 60s"
      docker logs explain-postgres 2>&1 | tail -n 50
      exit 1
    fi
    stage "Rebuilding the indexes the archive left empty"
    # Serial builds: planning a parallel build reads every index of the table, including the ones
    # still empty. $PGDATA expands inside the container.
    # shellcheck disable=SC2016
    docker exec --user postgres \
      -e PGOPTIONS='-c max_parallel_maintenance_workers=0 -c maintenance_work_mem=256MB' \
      explain-postgres sh -c \
      'psql -X -q -o /dev/null -v ON_ERROR_STOP=1 -U postgres -d postgres -f "$PGDATA/explain-rebuild-indexes.sql"'
    stage "Server ready"
    port="$(docker port explain-postgres 5432/tcp | head -n 1 | sed 's/.*://')"
    if ! [[ "$port" =~ ^[0-9]+$ ]]; then
      echo "::error::Could not resolve the published PostgreSQL host port"
      exit 1
    fi
    echo "DATABASE_URL=postgres://postgres@127.0.0.1:${port}/postgres" > "$database_url_file"
    ;;
  export)
    cat "$database_url_file" >> "$GITHUB_ENV"
    ;;
  *)
    echo "usage: $0 save|start|export" >&2
    exit 2
    ;;
esac
