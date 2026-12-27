#!/usr/bin/env bash
# Sourced by main-tests.yml. Writes Vitest and Playwright plan JSON for one push to main, from the
# push's `before` to its head. A failed plan is a warning, never a failed job: ci/test-plan-main
# records a missing plan as "run every file".
plans="$RUNNER_TEMP/plans"
mkdir -p "$plans"

main_plan() {
  local version runner ahead status auth framework code
  version=$(node -p "require('./package.json').devDependencies['no-mistakes'].replace(/^[^0-9]*/, '')")
  runner="$RUNNER_TEMP/no-mistakes-$version"
  # The workflow restores this directory from a cache keyed on the version, so only a new version installs.
  if [ ! -x "$runner/node_modules/.bin/no-mistakes" ]; then
    mkdir -p "$runner"
    echo '{}' > "$runner/package.json"
    pnpm add --dir "$runner" --ignore-scripts "no-mistakes@$version"
  fi

  # A new branch (all-zero before) has no range; the assembler records a fallback.
  if [[ ! "$BEFORE_SHA" =~ ^[0-9a-f]{40}$ || "$BEFORE_SHA" =~ ^0+$ ]]; then
    echo "::warning::no usable before SHA; recording a fallback"
    return 0
  fi
  read -r status ahead <<< "$(gh api "repos/$GITHUB_REPOSITORY/compare/$BEFORE_SHA...$GITHUB_SHA" \
    --jq '[.status, .ahead_by] | @tsv')"
  if [ "$status" != ahead ]; then
    echo "::warning::before is not an ancestor of the head ($status); recording a fallback"
    return 0
  fi

  # The head was checked out at depth 1. Deepen it to its own commits plus the before commit.
  auth=$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')
  echo "::add-mask::$auth"
  export GIT_CONFIG_COUNT=1
  export GIT_CONFIG_KEY_0="http.https://github.com/.extraheader"
  export GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $auth"
  git fetch --no-tags --depth=$((ahead + 1)) origin "$GITHUB_SHA"
  unset GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0 GH_TOKEN

  # One process per plan, each with its own deadline, so a slow plan cannot starve the other.
  for framework in vitest playwright; do
    code=0
    # Capped (in KiB) below the runner's 16 GB, as in test-plan-compute.sh.
    (
      ulimit -v 12000000 &&
        exec "$runner/node_modules/.bin/no-mistakes" --timeout 150 --lock-timeout 10 \
          tests plan "$framework" --base "$BEFORE_SHA" --head "$GITHUB_SHA" \
          --environment pullRequest --format json
    ) > "$plans/$framework.json" 2> "$plans/$framework.json.stderr" || code=$?
    cat "$plans/$framework.json.stderr" >&2
    if [ "$code" -ne 0 ]; then
      echo "::warning::$framework test plan failed (exit $code)"
      rm -f "$plans/$framework.json"
    fi
  done
}

(main_plan) || echo "::warning::test plan setup failed; the artifact records a fallback"
