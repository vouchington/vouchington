#!/usr/bin/env bash
set -euo pipefail
case "$LYCHEE_VERSION" in
  ''|*[!0-9A-Za-z._-]*) echo "::error::lychee-version must be a single token"; exit 2 ;;
esac
# lychee 0.24.0 changed asset naming and added .sha256 sidecars; older
# releases cannot be checksum-verified.
if ! awk -v version="$LYCHEE_VERSION" 'BEGIN {
  n = split(version, parts, ".")
  if (n != 3) exit 1
  for (i = 1; i <= 3; i++) if (parts[i] !~ /^[0-9]+$/) exit 1
  exit (parts[1] + 0 > 0 || parts[2] + 0 >= 24) ? 0 : 1
}'; then
  echo "::error::lychee-version must be 0.24.0 or newer (X.Y.Z); older releases have no checksum file"
  exit 2
fi
asset='lychee-{platform}.tar.gz'
if [ "$LYCHEE_VERSION" = 0.24.0 ]; then
  asset='lychee-lychee-v{version}-{platform}.tar.gz'
fi
LYCHEE_BIN_DIR="${RUNNER_TEMP:-$HOME/.local}/bin"
echo "$LYCHEE_BIN_DIR" >> "$GITHUB_PATH"
bash "$GITHUB_WORKSPACE/.vouchington-tooling-checkout/packages/vouchington-tooling/scripts/gha/install-github-release.sh" \
  --repo lycheeverse/lychee \
  --version "$LYCHEE_VERSION" \
  --asset "$asset" \
  --bin lychee \
  --tag-prefix 'lychee-v' \
  --bin-dir "$LYCHEE_BIN_DIR"
