#!/usr/bin/env bash
[[ "$PLANNER_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
runner="$RUNNER_TEMP/no-mistakes-$PLANNER_VERSION"
if [ -z "$CACHE_MATCHED_KEY" ]; then rm -rf "$runner"; fi
if [ ! -x "$runner/node_modules/.bin/no-mistakes" ]; then
  mkdir -p "$runner"
  echo '{}' > "$runner/package.json"
  timeout 45s pnpm add --dir "$runner" --ignore-scripts "no-mistakes@$PLANNER_VERSION"
fi
PLANS_DIR="$RUNNER_TEMP/plans"
mkdir -p "$PLANS_DIR"
for framework in vitest playwright; do
  if { [ "$framework" = vitest ] && [ "$VITEST_FULL" = true ]; } ||
    { [ "$framework" = playwright ] && [ "$PLAYWRIGHT_FULL" = true ]; }; then
    continue
  fi
  started=$(date +%s%3N)
  code=0
  timeout --kill-after=5s 160s "$runner/node_modules/.bin/no-mistakes" \
    --timeout 150 --lock-timeout 10 tests plan "$framework" \
    --base "$BASE_SHA" --head HEAD --environment pullRequest --format json --timings \
    > "$PLANS_DIR/$framework.json" || code=$?
  elapsed=$(($(date +%s%3N) - started))
  printf '{"wallTimeMs":%s,"exitCode":%s}\n' "$elapsed" "$code" > "$PLANS_DIR/$framework.metrics"
  if [ "$code" -ne 0 ]; then
    rm -f "$PLANS_DIR/$framework.json"
    echo "::warning::$framework test planning failed; running the full suite"
  fi
done
