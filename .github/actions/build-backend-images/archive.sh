#!/usr/bin/env bash
set -euo pipefail
if (( $(date +%s) >= ARCHIVE_DEADLINE )); then
  echo "::warning::Insufficient time to archive and upload safely. Publication will skip this commit."
  exit 0
fi
read -ra targets <<< "api $WORKERS"
images=()
for target in "${targets[@]}"; do
  images+=("$IMAGE_REPOSITORY/$target:$SHA_TAG")
done
docker image save "${images[@]}" |
  zstd -1 -T2 -o "$RUNNER_TEMP/images.tar.zst"
echo "sha256=$(sha256sum "$RUNNER_TEMP/images.tar.zst" | cut -d ' ' -f1)" >> "$GITHUB_OUTPUT"
