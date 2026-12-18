#!/usr/bin/env bash
# All callers start with an empty path on a miss and populate only the pinned input.
set -euo pipefail
bytes=$(du -sb -- "$@" | awk '{sum += $1} END {print sum}')
echo "Cache input $* is $bytes bytes"
if (( bytes > 0 && bytes <= 1073741824 )); then
  echo 'fits=true' >> "$GITHUB_OUTPUT"
fi
