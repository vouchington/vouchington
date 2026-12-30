#!/usr/bin/env bash
# Pre-node bootstrap download. After install, use ci/download-with-diagnostics.sh.
# Makes at most CI_DOWNLOAD_ATTEMPTS (default 2) attempts in total and logs every failed attempt; the
# wait after attempt N is CI_DOWNLOAD_BACKOFF_SECONDS x N (default 5 s, so 5, 10, 15, ...). It
# retries only a curl transport failure or a transient bad status (5xx, 408, 429, or a non-HTTP code such
# as 618); any other 4xx repeats on every attempt, so it fails at once. Each attempt is capped at
# --max-time 30: the 50 MB trivy archive downloads in about 1 s on a healthy link (measured) and the
# checksum file in well under 1 s, so 30 s is a generous multiple. Worst case per download is about
# 2 x 30 s + 5 s backoff = 65 s. A caller can pass its own --max-time after the destination and raise
# CI_DOWNLOAD_ATTEMPTS (the artifact action uses 5 for a GitHub 5xx, #7377).
# With CI_DOWNLOAD_EXPECTED_SHA256 set, a 2xx download must also hash to that value. A mismatch
# deletes the file and counts as one of the same attempts (#6992). A bad digest is refetched once at
# most, however many attempts remain: a second mismatch fails at once, naming the expected digest
# and both actuals.
# CI_DOWNLOAD_RESUME=true keeps partial bytes between attempts. In this mode HTTP error bodies are
# excluded, and a rejected range clears the partial file before the next bounded attempt. A timeout
# or stall (curl exit 28) has no wait there: the attempt already waited, and the next one only
# continues the file (#11294).
ci_download_to() {
  if [ "$#" -lt 2 ]; then
    echo "Error: ci_download_to requires both url and destination arguments" >&2
    return 1
  fi
  local url="$1"
  local destination="$2"
  shift 2
  # Unset means "no checksum wanted"; a set value must be a real digest, so an empty or malformed
  # one (a missing manifest entry, a truncated field) can never skip verification.
  if [ -n "${CI_DOWNLOAD_EXPECTED_SHA256+x}" ] && ! [[ "$CI_DOWNLOAD_EXPECTED_SHA256" =~ ^[0-9a-f]{64}$ ]]; then
    echo "Error: CI_DOWNLOAD_EXPECTED_SHA256 must be 64 lowercase hex digits, got '${CI_DOWNLOAD_EXPECTED_SHA256}'; refusing to download ${url} unverified" >&2
    return 1
  fi
  local attempts="${CI_DOWNLOAD_ATTEMPTS:-2}"
  local backoff="${CI_DOWNLOAD_BACKOFF_SECONDS:-5}"
  local resume="${CI_DOWNLOAD_RESUME:-false}"
  local attempt=1 http_status curl_status actual mismatches=0 resuming bytes received
  local -a actuals=() resume_options
  while true; do
    resume_options=(--location)
    resuming=false
    if [ "$resume" = true ]; then
      resume_options+=(--fail)
      if [ -s "$destination" ]; then
        resume_options+=(--continue-at -)
        resuming=true
      fi
    fi
    if http_status=$(
      curl \
        "${resume_options[@]}" \
        --silent \
        --show-error \
        --output "$destination" \
        --write-out '%{http_code}' \
        --connect-timeout 10 \
        --max-time 30 \
        "$@" \
        "$url"
    ); then
      curl_status=0
    else
      curl_status=$?
    fi
    if [ "$curl_status" -eq 0 ] && [[ "$http_status" =~ ^2[0-9][0-9]$ ]]; then
      if [ -z "${CI_DOWNLOAD_EXPECTED_SHA256+x}" ]; then
        return 0
      fi
      if command -v sha256sum >/dev/null 2>&1; then
        actual=$(sha256sum "$destination" | cut -d' ' -f1)
      else
        actual=$(shasum -a 256 "$destination" | cut -d' ' -f1)
      fi
      if [ "$actual" = "$CI_DOWNLOAD_EXPECTED_SHA256" ]; then
        return 0
      fi
      actuals+=("$actual")
      mismatches=$((mismatches + 1))
      rm -f "$destination"
      echo "DOWNLOAD CHECKSUM MISMATCH: ${url} → sha256 ${actual} (attempt ${attempt}/${attempts})"
      if [ "$attempt" -ge "$attempts" ] || [ "$mismatches" -ge 2 ]; then
        echo "::error::${url} checksum mismatch on ${mismatches} attempts: expected ${CI_DOWNLOAD_EXPECTED_SHA256}, got ${actuals[*]}" >&2
        return 1
      fi
      sleep $((backoff * attempt))
      attempt=$((attempt + 1))
      continue
    fi
    # Only resume mode keeps error bodies out of the file, so only there are its bytes the download.
    received=''
    if [ "$resume" = true ]; then
      bytes=0
      if [ -f "$destination" ]; then bytes=$(wc -c <"$destination"); fi
      # The arithmetic strips the padding macOS wc adds.
      received=", $((bytes)) bytes received so far"
    fi
    echo "DOWNLOAD FAILED: ${url} → HTTP ${http_status:-000} (curl exit ${curl_status}, attempt ${attempt}/${attempts})${received}"
    # After a 5xx on a range request, try a full download within the same budget
    # instead of repeating the failing range (#8264). A rejected range also needs
    # a fresh request (curl 33 or HTTP 416). Other 4xx responses
    # besides 408 and 429 fail immediately.
    if [ "$resuming" = true ] && { [ "$curl_status" -eq 33 ] || [ "$http_status" = 416 ] || [[ "$http_status" =~ ^5[0-9][0-9]$ ]]; }; then
      rm -f "$destination"
    elif { [ "$curl_status" -eq 0 ] || [ "$resume" = true ]; } &&
      [[ "$http_status" =~ ^4[0-9][0-9]$ ]] && [ "$http_status" != 408 ] && [ "$http_status" != 429 ]; then
      rm -f "$destination"
      return 1
    fi
    if [ "$attempt" -ge "$attempts" ]; then
      rm -f "$destination"
      return 1
    fi
    if [ "$resume" != true ]; then
      rm -f "$destination"
    fi
    if [ "$resume" != true ] || [ "$curl_status" -ne 28 ]; then
      sleep $((backoff * attempt))
    fi
    attempt=$((attempt + 1))
  done
}
