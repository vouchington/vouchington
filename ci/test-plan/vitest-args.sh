#!/usr/bin/env bash
# The caller supplies the existing runner command and its projects.
run_vitest_with_selection() {
  local files
  local -a args=()
  if [ -n "${CI_TEST_SELECTION:-}" ]; then
    files=$(node ci/test-plan/selection.mts) || return
    if [ -z "$files" ]; then
      echo '::error::An empty Vitest selection reached a test job'
      return 1
    fi
    read -r -a args <<<"$files"
  elif [ -n "${CI_SHARD_FILES:-}" ]; then
    read -r -a args <<<"$CI_SHARD_FILES"
  elif [ -n "${CI_SHARD:-}" ]; then
    args=(--shard "$CI_SHARD")
  fi
  "$@" "${args[@]}"
}
