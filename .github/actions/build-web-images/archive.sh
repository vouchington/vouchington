#!/usr/bin/env bash
set -euo pipefail
if (( $(date +%s) >= ARCHIVE_DEADLINE )); then
  echo "::warning::Insufficient time to archive and upload safely. Publication will skip this commit."
  exit 0
fi
docker image save "$IMAGE_REPOSITORY/web:$SHA_TAG" |
  zstd -1 -T2 -o "$RUNNER_TEMP/images.tar.zst"
echo "sha256=$(sha256sum "$RUNNER_TEMP/images.tar.zst" | cut -d ' ' -f1)" >> "$GITHUB_OUTPUT"
