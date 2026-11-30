#!/usr/bin/env bash
# Pre-node bootstrap download. After install, use ci/download-with-diagnostics.sh.
# Makes at most CI_DOWNLOAD_ATTEMPTS (default 2) attempts in total and logs every failed attempt. It
# retries only a curl transport failure or a transient bad status (5xx, 408, 429, or a non-HTTP code such
# as 618); any other 4xx repeats on every attempt, so it fails at once. Each attempt is capped at
# --max-time 30: the 50 MB trivy archive downloads in about 1 s on a healthy link (measured) and the
# checksum file in well under 1 s, so 30 s is a generous multiple. Worst case per download is about
# 2 x 30 s + 5 s backoff = 65 s.
ci_download_to() {
  if [ "$#" -lt 2 ]; then
    echo "Error: ci_download_to requires both url and destination arguments" >&2
    return 1
  fi
  local url="$1"
  local destination="$2"
  shift 2
  local attempts="${CI_DOWNLOAD_ATTEMPTS:-2}"
  local backoff="${CI_DOWNLOAD_BACKOFF_SECONDS:-5}"
  local attempt=1 http_status curl_status
  while true; do
    if http_status=$(
      curl \
        --location \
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
      return 0
    fi
    rm -f "$destination"
    echo "DOWNLOAD FAILED: ${url} → HTTP ${http_status:-000} (curl exit ${curl_status}, attempt ${attempt}/${attempts})"
    # curl exits 0 on a non-2xx status, so --retry never sees it. A 4xx other than 408/429 repeats
    # on every attempt, so it fails at once instead of being retried.
    if [ "$curl_status" -eq 0 ] && [[ "$http_status" =~ ^4[0-9][0-9]$ ]] && [ "$http_status" != 408 ] && [ "$http_status" != 429 ]; then
      return 1
    fi
    if [ "$attempt" -ge "$attempts" ]; then
      return 1
    fi
    sleep "$backoff"
    attempt=$((attempt + 1))
  done
}
