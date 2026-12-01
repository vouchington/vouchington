#!/usr/bin/env bash
set -euo pipefail
expected='3737fbbdd791e04e7a831640b681f3397a376498e80e2ad9b1b2d27296f239bc'
# A checksum mismatch deletes the download and fetches it once more (two attempts in total, #6992);
# a second mismatch fails naming the expected checksum and each attempt's actual. A curl failure
# still fails at once.
actuals=()
verified=false
for attempt in 1 2; do
  rm -f "$REGCTL_PATH"
  curl --fail --silent --show-error --location --connect-timeout 10 --max-time 90 \
    https://github.com/regclient/regclient/releases/download/v0.11.7/regctl-linux-amd64 \
    --output "$REGCTL_PATH"
  if printf '%s  %s\n' "$expected" "$REGCTL_PATH" | sha256sum --check --status; then
    chmod 755 "$REGCTL_PATH"
    verified=true
    break
  fi
  actual="$(sha256sum "$REGCTL_PATH" | cut -d ' ' -f 1)"
  actuals+=("$actual")
  echo "::warning::regctl checksum mismatch (attempt ${attempt}/2): got ${actual}" >&2
done
if [ "$verified" != true ]; then
  rm -f "$REGCTL_PATH"
  echo "::error::regctl checksum mismatch on both attempts: expected ${expected}, got ${actuals[0]} and ${actuals[1]}" >&2
  exit 1
fi
