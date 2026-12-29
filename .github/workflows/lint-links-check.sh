#!/usr/bin/env bash
set -euo pipefail
case "$LYCHEE_CONFIG" in
  ''|-*) echo "::error::config must be a repository path"; exit 2 ;;
esac
bash "$GITHUB_WORKSPACE/.vouchington-tooling-checkout/packages/vouchington-tooling/scripts/gha/lint-links.sh" \
  --config "$LYCHEE_CONFIG"
