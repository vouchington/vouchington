#!/usr/bin/env bash
# Runs `mise install` with a bounded retry. GitHub release downloads fail intermittently on
# hosted runners (a checksum file without the asset, a lockfile URL that will not resolve), and
# mise reports those as install errors rather than retrying them. Every attempt's output stays
# in the log, and a failure that repeats on every attempt still fails the step.
set -uo pipefail

attempts="${MISE_INSTALL_ATTEMPTS:-3}"
backoff_seconds="${MISE_INSTALL_BACKOFF_SECONDS:-10}"

attempt=1
while true; do
  echo "::group::mise install (attempt ${attempt}/${attempts})"
  mise install "$@"
  status=$?
  echo "::endgroup::"
  if [ "$status" -eq 0 ]; then
    exit 0
  fi
  echo "::warning::mise install attempt ${attempt}/${attempts} failed with exit ${status}"
  if [ "$attempt" -ge "$attempts" ]; then
    echo "mise install failed on all ${attempts} attempts" >&2
    exit "$status"
  fi
  sleep "$backoff_seconds"
  attempt=$((attempt + 1))
done
