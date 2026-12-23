#!/usr/bin/env bash
if [ -f coverage/lcov.info ]; then
  mkdir -p coverage-full
  cp coverage/lcov.info coverage-full/lcov.info
fi
# backend-modules runs under bun test, which writes its own LCOV; append it to the Vitest one.
if [ -f coverage-bun/lcov.info ]; then
  mkdir -p coverage-full
  cat coverage-bun/lcov.info >>coverage-full/lcov.info
fi
