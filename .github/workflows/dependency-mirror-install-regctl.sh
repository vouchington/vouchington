#!/usr/bin/env bash
set -euo pipefail
# shellcheck disable=SC1091
source "$(dirname "${BASH_SOURCE[0]}")/../../ci/curl-to.sh"
expected='3737fbbdd791e04e7a831640b681f3397a376498e80e2ad9b1b2d27296f239bc'
url='https://github.com/regclient/regclient/releases/download/v0.11.7/regctl-linux-amd64'
# Two attempts in total (#6992): ci_download_to retries a transport failure, a 5xx, 408, 429 and a
# checksum mismatch (deleting the download first), fails at once on any other 4xx, and names the
# expected checksum and each attempt's actual if the last attempt still mismatches.
CI_DOWNLOAD_EXPECTED_SHA256="$expected" ci_download_to "$url" "$REGCTL_PATH" --max-time 90
echo "${expected}  $REGCTL_PATH" | sha256sum -c -
chmod 755 "$REGCTL_PATH"
