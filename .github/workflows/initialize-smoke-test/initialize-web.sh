#!/usr/bin/env bash
set -euo pipefail

cp .github/actions/build-backend-images/s3-test-buckets.env "$HOME/voucha.env"

cd "$SMOKE_WORKTREE"
./dev/initialize web
