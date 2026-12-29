#!/usr/bin/env bash
set -euo pipefail

# The test suites peaked below 42 MiB locally. Leave room for larger fixtures.
# Hook tests run git and pnpm shims from TMPDIR, so probe execution on the mount.
if [[ -w /dev/shm ]] && (( $(df -Pk /dev/shm | awk 'NR == 2 {print $4}') >= 262144 )); then
  dir=$(mktemp -d /dev/shm/tooling.XXXXXX)
  printf '#!/bin/sh\nexit 0\n' > "$dir/probe"
  chmod +x "$dir/probe"
  if "$dir/probe"; then
    echo "path=$dir" >> "$GITHUB_OUTPUT"
    exit 0
  fi
fi
echo 'Using runner temporary storage because shared memory is unavailable, small or noexec.'
echo "path=$RUNNER_TEMP" >> "$GITHUB_OUTPUT"
