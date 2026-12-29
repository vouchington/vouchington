#!/usr/bin/env bash
# Downloads same-run artifacts over the REST API and verifies each against its recorded digest.
# Every network call has a finite deadline so the step always exits once the files are on disk.
set -euo pipefail

# shellcheck disable=SC1091
source "$(dirname "${BASH_SOURCE[0]}")/../../../ci/curl-to.sh"

api="${GITHUB_API_URL:-https://api.github.com}/repos/${ARTIFACT_REPOSITORY}"
name="${ARTIFACT_NAME:-}"
pattern="${ARTIFACT_PATTERN:-}"
merge="${ARTIFACT_MERGE_MULTIPLE:-false}"
expected_names="${ARTIFACT_EXPECTED_NAMES:-}"
wait_timeout="${ARTIFACT_WAIT_TIMEOUT_SECONDS:-120}"
poll_interval="${ARTIFACT_POLL_INTERVAL_SECONDS:-5}"
speed_limit="${ARTIFACT_MINIMUM_SPEED_BYTES_PER_SECOND:-1048576}"
stall_seconds="${ARTIFACT_STALL_SECONDS:-20}"
resume="${ARTIFACT_RESUME:-false}"
archive_attempts="${CI_DOWNLOAD_ATTEMPTS:-5}"
archive_timeout="${ARTIFACT_ARCHIVE_TIMEOUT_SECONDS:-120}"
list_request_timeout="${ARTIFACT_LIST_TIMEOUT_SECONDS:-30}"
if [[ "$resume" == 'true' ]]; then
  archive_attempts="${CI_DOWNLOAD_ATTEMPTS:-3}"
  archive_timeout=150
  list_request_timeout="${ARTIFACT_LIST_TIMEOUT_SECONDS:-15}"
fi

if ! [[ "$speed_limit" =~ ^[1-9][0-9]*$ ]]; then
  echo "::error::minimum-speed-bytes-per-second must be a positive integer." >&2
  exit 1
fi

if ! [[ "$stall_seconds" =~ ^[1-9][0-9]*$ ]]; then
  echo "::error::ARTIFACT_STALL_SECONDS must be a positive integer." >&2
  exit 1
fi

if [[ -n "$name" && -n "$pattern" ]]; then
  echo "::error::Set only one of name and pattern." >&2
  exit 1
fi

# curl's own retry covers one transport blip (a DNS resolve timeout or a 5xx, #5531); plain
# --retry skips DNS failures, hence --retry-all-errors. Each attempt keeps its --max-time deadline.
call() {
  curl --fail --silent --show-error --location --connect-timeout 10 --max-time "$1" \
    --retry 3 --retry-all-errors \
    --header "Authorization: Bearer ${GH_TOKEN}" \
    --header 'Accept: application/vnd.github+json' \
    --header 'X-GitHub-Api-Version: 2022-11-28' "${@:2}"
}

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

# The run's artifact listing is eventually consistent: it can omit an artifact a finished job just
# uploaded (#5673), so a pattern download alone cannot tell a partial listing from a complete one.
list_artifacts() {
  artifacts='[]'
  local page=1
  while :; do
    call "$list_request_timeout" -o "$scratch/page.json" "${api}/actions/runs/${ARTIFACT_RUN_ID}/artifacts?per_page=100&page=${page}"
    artifacts="$(jq -c --slurpfile next "$scratch/page.json" '. + ($next[0].artifacts | map(select(.expired | not)))' <<<"$artifacts")"
    if [[ "$(jq '.artifacts | length' "$scratch/page.json")" -lt 100 ]]; then break; fi
    page=$((page + 1))
  done
}

# Prints each expected name absent from the current listing.
missing_names() {
  local expected
  for expected in ${expected_names//,/ }; do
    jq -e --arg n "$expected" 'any(.[]; .name == $n)' <<<"$artifacts" >/dev/null || echo "$expected"
  done
}

list_artifacts
if [[ -n "$expected_names" ]]; then
  deadline=$((SECONDS + wait_timeout))
  while [[ -n "$(missing_names)" && "$SECONDS" -lt "$deadline" ]]; do
    echo "Waiting for artifacts not yet listed: $(missing_names | paste -sd, -)"
    sleep "$poll_interval"
    list_artifacts
  done
  missing="$(missing_names | paste -sd, -)"
  if [[ -n "$missing" ]]; then
    echo "::error::Artifacts missing from run ${ARTIFACT_RUN_ID} after ${wait_timeout}s: ${missing}." >&2
    exit 1
  fi
fi

# A rerun leaves the earlier attempt's artifact in the listing under the same name. Keep only the
# newest per name, by highest id: ids rise monotonically with creation, and unlike created_at they
# never tie. The stale copy can be permanently unservable (HTTP 500) while the current one is fine.
artifacts="$(jq -c 'group_by(.name) | map(max_by(.id))' <<<"$artifacts")"

matched=0
while IFS= read -r artifact; do
  artifact_name="$(jq -r .name <<<"$artifact")"
  if [[ -n "$name" ]]; then
    [[ "$artifact_name" == "$name" ]] || continue
  elif [[ -n "$pattern" ]]; then
    # shellcheck disable=SC2053
    [[ "$artifact_name" == $pattern ]] || continue
  fi
  matched=$((matched + 1))
  id="$(jq -r .id <<<"$artifact")"
  expected="$(jq -r '.digest // ""' <<<"$artifact")"
  if ! [[ "$expected" =~ ^sha256:[0-9a-f]{64}$ ]]; then
    echo "::error::Artifact ${artifact_name} has no SHA-256 digest to verify (want sha256:<64 hex>, got '${expected}')." >&2
    exit 1
  fi
  archive="$scratch/${id}.zip"
  # The default five attempts cover transient GitHub 503s (#7377). Resume mode spends its budget
  # on three longer requests and keeps the partial bytes between transient failures.
  # Cut off a request below the caller's speed floor for the stall window (default 20 seconds).
  # The request deadline also bounds transfers that continue to make progress.
  CI_DOWNLOAD_RESUME="$resume" CI_DOWNLOAD_ATTEMPTS="$archive_attempts" \
    CI_DOWNLOAD_EXPECTED_SHA256="${expected#sha256:}" ci_download_to \
    "${api}/actions/artifacts/${id}/zip" "$archive" --max-time "$archive_timeout" --speed-limit "$speed_limit" --speed-time "$stall_seconds" \
    --header "Authorization: Bearer ${GH_TOKEN}" \
    --header 'Accept: application/vnd.github+json' \
    --header 'X-GitHub-Api-Version: 2022-11-28' || {
    echo "::error::Artifact ${artifact_name} could not be downloaded and verified against ${expected}." >&2
    exit 1
  }
  destination="$ARTIFACT_PATH"
  if [[ -z "$name" && "$merge" != 'true' ]]; then destination="${destination}/${artifact_name}"; fi
  mkdir -p "$destination"
  unzip -q -o "$archive" -d "$destination"
  echo "Downloaded ${artifact_name} (${expected}) to ${destination}"
done < <(jq -c '.[]' <<<"$artifacts")

if [[ "$matched" -eq 0 ]]; then
  if [[ -n "$name" ]]; then
    echo "::error::No artifact named ${name} in run ${ARTIFACT_RUN_ID}." >&2
    exit 1
  fi
  echo "::warning::No artifacts matched in run ${ARTIFACT_RUN_ID}."
fi
