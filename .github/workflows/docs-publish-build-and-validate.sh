#!/usr/bin/env bash
set -euo pipefail
node ci/render-mcp-docs.mts delivery/docs/mcp
test -f delivery/docs/mcp/index.html
test -f delivery/docs/mcp/mcp.json
if find delivery -type l -print -quit | grep -q .; then
  echo '::error::Documentation delivery contains a symbolic link'
  exit 1
fi
if find delivery ! -type f ! -type d -print -quit | grep -q .; then
  echo '::error::Documentation delivery contains a non-regular entry'
  exit 1
fi
