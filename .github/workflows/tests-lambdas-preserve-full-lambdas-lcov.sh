#!/usr/bin/env bash
if [ -f coverage/lcov.info ]; then
  mkdir -p coverage-full
  cp coverage/lcov.info coverage-full/lcov.info
fi
# Append the isolated mock suite to the emulator-backed suite.
for lcov in coverage-bun/*/lcov.info; do
  [ -f "$lcov" ] || continue
  mkdir -p coverage-full
  cat "$lcov" >>coverage-full/lcov.info
done
