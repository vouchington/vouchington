#!/usr/bin/env bash
node ci/native-coverage.mts "$RUNNER_TEMP/native-mv-v8" "$RUNNER_TEMP/native-mv-coverage" 'backend/{api,data-stores,modules,queues,services,workers}/**/*.mts'
