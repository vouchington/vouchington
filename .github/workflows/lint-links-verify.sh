#!/usr/bin/env bash
set -euo pipefail
case "$LYCHEE_CONFIG" in
  ''|-*) echo "::error::config must be a repository path"; exit 2 ;;
esac
actual="$(
  printf '%s\n%s\n' "$EXCLUDED_URLS" "$CHECKED_URLS" | sed '/^$/d' \
    | lychee --dump --cache=false --config "$LYCHEE_CONFIG" - \
    | sort
)"
expected="$(printf '%s\n' "$CHECKED_URLS" | sed '/^$/d' | sort)"
test "$actual" = "$expected"
