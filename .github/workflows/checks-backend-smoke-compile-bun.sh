#!/usr/bin/env bash
set -euo pipefail
OUT_DIR="$RUNNER_TEMP/bun-executables"
bun backend/scripts/bun-compiler/smoke-undici.mts
bun backend/scripts/bun-compiler/compile-backend-binaries.mts "$OUT_DIR"
{
  echo "API_EXECUTABLE=$OUT_DIR/api"
  echo "WORKER_IO_EXECUTABLE=$OUT_DIR/worker-io"
  echo "WORKER_CPU_EXECUTABLE=$OUT_DIR/worker-cpu"
  echo "LD_LIBRARY_PATH=$OUT_DIR/lib"
  cat .github/actions/build-backend-images/s3-test-buckets.env
} >> "$GITHUB_ENV"
