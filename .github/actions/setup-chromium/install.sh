#!/usr/bin/env bash
set -euo pipefail
if [[ -z "$MATCH" ]]; then rm -rf -- "$HOME/.cache/ms-playwright"; fi
install_browser() {
  python3 node_modules/vouchington-tooling/scripts/run-bounded.py "$LIMIT" pnpm exec playwright install chromium
}
install_browser || install_browser
probe=node_modules/vouchington-tooling/scripts/chromium-launch-probe.mjs
if ! node "$probe"; then
  bash ci/wait-for-apt-locks.sh
  pnpm exec playwright install-deps chromium
  node "$probe"
fi
