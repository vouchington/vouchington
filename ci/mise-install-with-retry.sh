#!/usr/bin/env bash
# Runs `mise install` with one retry (2 attempts in total). GitHub release downloads fail
# intermittently on hosted runners and mise reports that as an install error ("no checksum entry
# found for ... in checksum file", "lockfile entry for ... locks https://github.com/...") rather than
# retrying it. Those messages are exactly the transient failure, so the retry does not filter on the
# message. A retry cannot accept bad content: mise downloads and verifies the artifact against its
# checksum or lockfile again on every attempt. Every attempt's output stays in the log and a failure
# that repeats still fails the step. Worst case added time: one extra install attempt (the 3-minute
# step budget) plus the backoff below.
set -uo pipefail

attempts="${MISE_INSTALL_ATTEMPTS:-2}"
backoff_seconds="${MISE_INSTALL_BACKOFF_SECONDS:-10}"

attempt=1
while true; do
  echo "::group::mise install (attempt ${attempt}/${attempts})"
  mise install "$@"
  status=$?
  echo "::endgroup::"
  if [ "$status" -eq 0 ]; then
    break
  fi
  echo "::warning::mise install attempt ${attempt}/${attempts} failed with exit ${status}"
  if [ "$attempt" -ge "$attempts" ]; then
    echo "mise install failed on all ${attempts} attempts" >&2
    exit "$status"
  fi
  sleep "$backoff_seconds"
  attempt=$((attempt + 1))
done

# With `install: false` mise-action no longer puts each tool's install directory on PATH, which
# leaves only shims that cannot resolve a version outside the repository directory. Restore it.
if [ -n "${GITHUB_PATH:-}" ]; then
  mise bin-paths "$@" >> "$GITHUB_PATH"
fi
