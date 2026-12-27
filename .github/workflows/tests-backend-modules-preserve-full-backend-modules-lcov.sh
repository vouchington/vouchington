#!/usr/bin/env bash
if [ -f coverage/lcov.info ]; then
  mkdir -p coverage-full
  cp coverage/lcov.info coverage-full/lcov.info
fi
# Append each additional Bun project to the backend-no-data-mocks report.
for lcov in coverage-bun/*/lcov.info; do
  [ -f "$lcov" ] || continue
  mkdir -p coverage-full
  cat "$lcov" >>coverage-full/lcov.info
done
