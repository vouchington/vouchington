#!/usr/bin/env bash
if [ -f coverage/lcov.info ]; then
  mkdir -p coverage-full
  cp coverage/lcov.info coverage-full/lcov.info
fi
# Projects that run under bun test write one LCOV each; append them to the Vitest one.
for lcov in coverage-bun/*/lcov.info; do
  [ -f "$lcov" ] || continue
  mkdir -p coverage-full
  cat "$lcov" >>coverage-full/lcov.info
done
