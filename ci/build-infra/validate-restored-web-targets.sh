#!/usr/bin/env bash
set -eo pipefail

python3 "$GITHUB_WORKSPACE/node_modules/vouchington-tooling/scripts/run-bounded.py" 15 node ci/web-build-cache-manifest.mts verify
