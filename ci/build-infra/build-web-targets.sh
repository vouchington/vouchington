#!/usr/bin/env bash
set -eo pipefail

if [ -f .env ]; then set -a; source .env; set +a; fi
export NEXT_TEST_BUILD=1
export NEXT_PUBLIC_ASSET_PREFIX=''
# run-bounded kills the build process group; timeout-minutes on this composite step did
# not (merge-group run 37572766026).
python3 "$GITHUB_WORKSPACE/node_modules/vouchington-tooling/scripts/run-bounded.py" 150 node ci/setup-web-integration.mts
