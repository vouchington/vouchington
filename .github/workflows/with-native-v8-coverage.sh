#!/usr/bin/env bash
set -euo pipefail

if [[ -n ${NATIVE_V8_COVERAGE_DIR:-} ]]; then
  export NODE_V8_COVERAGE="$NATIVE_V8_COVERAGE_DIR"
  export NODE_DISABLE_COMPILE_CACHE=1
fi

exec "$@"
