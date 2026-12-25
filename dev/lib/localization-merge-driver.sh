#!/bin/sh
set -eu

repo_root=${1:-.}
common_dir=$(git -C "$repo_root" rev-parse --path-format=absolute --git-common-dir)
common_config="$common_dir/config"

# Every worktree shares this file, and another session can hold its lock for as long as a sandboxed
# command runs, so write only a value that differs.
set_config() {
  current=$(git config --file "$common_config" --get-all "$1" || true)
  [ "$current" = "$2" ] || git config --file "$common_config" --replace-all "$1" "$2"
}

set_config merge.vouchington-localization.name 'Merge localization catalog rows'
set_config merge.vouchington-localization.driver \
  'vouchington-localization git-merge %O %A %B --path %P'
