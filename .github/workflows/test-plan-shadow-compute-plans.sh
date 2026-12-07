#!/usr/bin/env bash
# Sourced by test-plan-shadow.yml. Writes Vitest and Playwright plan JSON for the pull request
# checked out in ./pr: a pull request or a merge group. A failed plan is a warning, never a failed job:
# the comparison step reports a missing plan as a full-suite run with a planner error.
plans="$RUNNER_TEMP/plans"
mkdir -p "$plans"

shadow_plan() {
  local version merge_base ahead auth framework runner code
  version=$(node -p "require('./package.json').devDependencies['no-mistakes'].replace(/^[^0-9]*/, '')")
  runner="$RUNNER_TEMP/no-mistakes-$version"
  # The workflow restores this directory from a cache keyed on the version, so only a new version installs.
  if [ ! -x "$runner/node_modules/.bin/no-mistakes" ]; then
    mkdir -p "$runner"
    echo '{}' > "$runner/package.json"
    pnpm add --dir "$runner" --ignore-scripts "no-mistakes@$version"
  fi

  # Pull requests diff against the merge base with the base branch. A merge group diffs against the
  # base commit GitHub encodes at the end of its ref, gh-readonly-queue/<base>/pr-<N>-<base sha>.
  # Either way the source is a commit reachable from HEAD, so the plan sees exactly the group's or
  # the pull request's own changes.
  if [ "$SOURCE_EVENT" = merge_group ]; then
    if [[ ! "$SOURCE_BRANCH" =~ ^gh-readonly-queue/(.+)/pr-[0-9]+-([0-9a-f]{40})$ ]]; then
      echo "::warning::unrecognized merge group ref"
      return 1
    fi
    BASE_REF="${BASH_REMATCH[1]}"
    merge_base="${BASH_REMATCH[2]}"
    ahead=$(gh api "repos/$GITHUB_REPOSITORY/compare/$merge_base...$HEAD_SHA" --jq '.ahead_by')
  else
    read -r merge_base ahead <<< "$(gh api "repos/$GITHUB_REPOSITORY/compare/$BASE_REF...$HEAD_SHA" \
      --jq '[.merge_base_commit.sha, .ahead_by] | @tsv')"
  fi
  echo "base=$BASE_REF merge_base=$merge_base ahead=$ahead"

  # The head was checked out at depth 1. Deepen it to its own commits plus the base commit.
  auth=$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')
  echo "::add-mask::$auth"
  export GIT_CONFIG_COUNT=1
  export GIT_CONFIG_KEY_0="http.https://github.com/.extraheader"
  export GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $auth"
  cd pr || return 1
  git fetch --no-tags --depth=$((ahead + 1)) origin "$HEAD_SHA"
  # The planner reads the checked-out config and files, so it must not see the token.
  unset GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0 GH_TOKEN

  # One process per plan, each with its own deadline, so a slow plan cannot starve the other. The
  # exit code and stderr go beside each plan so the report can say why a plan is missing.
  for framework in vitest playwright; do
    code=0
    "$runner/node_modules/.bin/no-mistakes" --timeout 150 --lock-timeout 10 tests plan "$framework" \
      --base "$merge_base" --head HEAD --environment pullRequest --format json --timings \
      > "$plans/$framework.json" 2> "$plans/$framework.json.stderr" || code=$?
    echo "$code" > "$plans/$framework.json.exit"
    cat "$plans/$framework.json.stderr" >&2
    if [ "$code" -ne 0 ]; then echo "::warning::$framework test plan failed"; fi
  done
}

(shadow_plan) || echo "::warning::test plan setup failed; the comparison reports it"
