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
python3 "$GITHUB_WORKSPACE/node_modules/vouchington-tooling/scripts/run-bounded.py" "$command_budget" pnpm exec ./ci/with-node-test-options playwright test --config playwright.credentialed.config.mts "${spec_args[@]+"${spec_args[@]}"}"
