#!/usr/bin/env bash
set -euo pipefail

read -ra args <<< "$LISTED_DIRS"
if [[ "$SHARD" == rest ]]; then
  args=("${args[@]/#/--ignore-pattern=}")
fi

case "$LINTER" in
  oxlint) pnpm exec oxlint --type-aware --deny-warnings "${args[@]}" ;;
  # Without --no-script Bun would recursively invoke the root lint script.
  bun-lint) bun lint --no-script --type-aware --max-warnings=0 "${args[@]}" ;;
  *) echo "Unknown linter: $LINTER" >&2; exit 1 ;;
esac
