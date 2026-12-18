#!/usr/bin/env bash
set -euo pipefail
# Reserve 100s for service startup before the clock starts and 20s for teardown.
deadline="${CREDENTIALED_JOB_DEADLINE_EPOCH:?Missing validated job deadline}"
if [[ ! "$deadline" =~ ^[0-9]+$ ]]; then
  echo "::error::Invalid validated job deadline"
  exit 1
fi
remaining=$((deadline - $(date +%s) - 120))
if [ "$remaining" -le 0 ]; then
  echo "::error::Insufficient remaining job time; credentialed command was not started"
  exit 1
fi
command_budget=240
if [ "$remaining" -lt "$command_budget" ]; then command_budget="$remaining"; fi
spec_args=()
if [ -n "${CI_TEST_SELECTION:-}" ]; then
  patterns=$(node --input-type=module --eval '
    import { decodeSelection } from "./ci/test-plan/selection.mts"
    const files = decodeSelection(process.env.CI_TEST_SELECTION)
    if (!files?.length) throw new Error("Empty credentialed Playwright selection")
    console.log(files.map(file => RegExp.escape("/" + file) + "$").join(" "))
  ')
  read -r -a spec_args <<<"$patterns"
fi
python3 "$GITHUB_WORKSPACE/node_modules/vouchington-tooling/scripts/run-bounded.py" "$command_budget" pnpm exec ./ci/with-node-test-options playwright test --config playwright.credentialed.config.mts "${spec_args[@]+"${spec_args[@]}"}" && test_exit=0 || test_exit=$?
# `trace: 'on-first-retry'` (playwright/config/shared-config.mts, shared by this
# config) writes a trace.zip only for a test's first retry attempt, so its presence
# under test-results/ is a direct signal that something retried in this run -- a
# flake if the retry then passed, a confirmed failure otherwise. Same rationale as
# the sharded tests-playwright.yml job's run-playwright step.
if find test-results -name 'trace.zip' -print -quit 2>/dev/null | grep -q .; then
  echo "retried=true" >> "${GITHUB_OUTPUT:-/dev/null}"
else
  echo "retried=false" >> "${GITHUB_OUTPUT:-/dev/null}"
fi
exit "$test_exit"
