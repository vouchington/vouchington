#!/usr/bin/env bash
pnpm exec c8 report --reporter lcovonly --extension .mts --temp-directory "$RUNNER_TEMP/native-mv-v8" --reports-dir "$RUNNER_TEMP/native-mv-coverage" --include 'backend/{api,data-stores,modules,queues,services,workers}/**/*.mts' --exclude '**/*.test.mts'
