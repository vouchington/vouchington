#!/usr/bin/env bash
# Runs `mise install` with one retry (2 attempts in total, #6992). GitHub release downloads fail
# intermittently on hosted runners and mise reports that as an install error rather than retrying
# it, so the retry does not filter on the message. The one exception is an HTTP 4xx other than
# 408/429, which a second attempt would only repeat, so it fails at once.
# mise caches every download under its data directory and re-verifies that cached file on the next
# attempt, so a corrupt cached download fails the same way again ("Checksum mismatch for file
# ..."). Before the second attempt this script therefore deletes the downloads cache and mise
# fetches fresh bytes. The lockfile and mise's checksum verification are untouched: if the second
# download also mismatches the step fails, naming the expected checksum and each attempt's actual.
# Each attempt is capped at MISE_INSTALL_ATTEMPT_TIMEOUT_SECONDS (default 60). Healthy installs in
# recent actionlint runs took 2 to 5 s, so 60 s is a generous multiple. Worst case, when both
# attempts hang, is 60 s + 10 s backoff + 60 s = 130 s; the workflow step's timeout-minutes still
# bounds the step.
# In GitHub Actions the step must set `env: MISE_GITHUB_TOKEN: ${{ github.token }}` (#7004). Without
# a token mise calls the GitHub API anonymously and hits the shared-IP rate limit, so a missing
# token fails here before mise runs. Outside Actions the script does not check.
set -uo pipefail

if [ "${GITHUB_ACTIONS:-}" = true ] && [ -z "${MISE_GITHUB_TOKEN:-}" ] && [ -z "${GITHUB_TOKEN:-}" ]; then
  # shellcheck disable=SC2016 # the ${{ }} text is literal advice for the workflow author
  echo '::error::mise install has no GitHub token; set `env: MISE_GITHUB_TOKEN: ${{ github.token }}` on the step that runs ci/mise-install-with-retry.sh' >&2
  exit 1
fi

attempts="${MISE_INSTALL_ATTEMPTS:-2}"
backoff_seconds="${MISE_INSTALL_BACKOFF_SECONDS:-10}"
attempt_timeout="${MISE_INSTALL_ATTEMPT_TIMEOUT_SECONDS:-60}"
downloads_dir="${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}/downloads"
log_dir="$(mktemp -d)"
trap 'rm -rf "$log_dir"' EXIT

attempt=1
while true; do
  log="$log_dir/attempt-${attempt}.log"
  echo "::group::mise install (attempt ${attempt}/${attempts})"
  # Output goes to a file, not a pipe, so an orphaned child of a timed-out mise cannot hold the step open.
  timeout "$attempt_timeout" mise install "$@" >"$log" 2>&1
  status=$?
  cat "$log"
  echo "::endgroup::"
  if [ "$status" -eq 0 ]; then
    break
  fi
  if [ "$status" -eq 124 ]; then
    echo "mise install attempt ${attempt} timed out after ${attempt_timeout}s" >&2
  fi
  echo "::warning::mise install attempt ${attempt}/${attempts} failed with exit ${status}"
  if grep -qE 'client error \(4[0-9][0-9]' "$log" && ! grep -qE 'client error \((408|429)' "$log"; then
    echo "mise install got an HTTP 4xx response; a second attempt would repeat it" >&2
    exit "$status"
  fi
  if [ "$attempt" -ge "$attempts" ]; then
    echo "mise install failed on all ${attempts} attempts" >&2
    if grep -qi 'checksum mismatch' "$log_dir"/attempt-*.log; then
      echo "::error::mise install checksum mismatch on every attempt; expected and actual checksums:" >&2
      grep -iHE 'checksum mismatch|expected|actual' "$log_dir"/attempt-*.log >&2
    fi
    exit "$status"
  fi
  echo "Deleting ${downloads_dir} so the next attempt downloads fresh bytes" >&2
  rm -rf "$downloads_dir"
  sleep "$backoff_seconds"
  attempt=$((attempt + 1))
done

# With `install: false` mise-action no longer puts each tool's install directory on PATH, which
# leaves only shims that cannot resolve a version outside the repository directory. Restore it.
if [ -n "${GITHUB_PATH:-}" ]; then
  mise bin-paths "$@" >> "$GITHUB_PATH"
fi
