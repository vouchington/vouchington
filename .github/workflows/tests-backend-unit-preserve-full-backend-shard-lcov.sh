#!/usr/bin/env bash
if [ ! -s coverage/lcov.info ]; then
  echo "::error::Backend shard did not write coverage/lcov.info" >&2
  exit 1
fi
mkdir -p coverage-full
cp coverage/lcov.info coverage-full/lcov.info
