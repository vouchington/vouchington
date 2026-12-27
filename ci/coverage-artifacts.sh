#!/usr/bin/env bash
set -euo pipefail

if [[ ${1:-} != area-check ]]; then
  echo "Usage: $0 area-check" >&2
  exit 2
fi

area="${COVERAGE_AREA:?COVERAGE_AREA is required}"
if [[ ${COVERAGE_ALLOW_EMPTY:-false} == true ]]; then
  # A named run with no source records still checks for missing executable changes.
  mkdir -p coverage-artifacts/no-producers
  echo "TN:no-producers" >coverage-artifacts/no-producers/lcov.info
elif [[ ! -d coverage-artifacts || -z "$(find coverage-artifacts -type f -name lcov.info -print -quit)" ]]; then
  echo "::error::No LCOV artifacts found for the $area area coverage gate." >&2
  exit 1
fi

config="$(mktemp "${RUNNER_TEMP:-${TMPDIR:-/var/tmp}}/coverage-patch.XXXXXX.yml")"
trap 'rm -f "$config"' EXIT
node ci/coverage-area-rules.mts "$area" "${COVERAGE_BASE:?}" "${COVERAGE_HEAD:?}" >"$config"
node ci/filter-bun-coverage.mts
pnpm exec no-mistakes check --root . --config "$config" --only coverage-patch --only crap
