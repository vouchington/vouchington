#!/usr/bin/env bash
set -euo pipefail

set -a
# shellcheck source=/dev/null
source .github/actions/build-backend-images/s3-test-buckets.env
set +a

cd "$SMOKE_WORKTREE"
./dev/initialize web
