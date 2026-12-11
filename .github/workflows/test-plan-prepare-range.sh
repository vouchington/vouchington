#!/usr/bin/env bash
# Plan the checked-out revision that the suites will run.
if [ "$GITHUB_EVENT_NAME" = pull_request ]; then
  base=$(git rev-parse HEAD^1)
elif [[ "$MERGE_BASE" =~ ^[0-9a-f]{40}$ ]] &&
  [[ "$GITHUB_REF" =~ ^refs/heads/gh-readonly-queue/.+/pr-([0-9]+)-[0-9a-f]{40}$ ]]; then
  PR_NUMBER="${BASH_REMATCH[1]}"
  base="$MERGE_BASE"
  if ! git merge-base --is-ancestor "$base" HEAD; then
    read -r comparison ahead <<< "$(gh api "repos/$GITHUB_REPOSITORY/compare/$base...$GITHUB_SHA" \
      --jq '[.status, .ahead_by] | @tsv')"
    [[ "$comparison" = ahead && "$ahead" =~ ^[1-9][0-9]*$ ]]
    auth=$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)
    echo "::add-mask::$auth"
    GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader \
      GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $auth" \
      git fetch --no-tags --depth="$((ahead + 1))" origin "$GITHUB_SHA"
    git merge-base --is-ancestor "$base" HEAD
  fi
else
  echo '::warning::Could not resolve the merge group base'
  exit 1
fi
[[ "$PR_NUMBER" =~ ^[1-9][0-9]*$ ]]
# Read current labels so rerunning an existing workflow honors label changes as well.
labels=$(gh api "repos/$GITHUB_REPOSITORY/pulls/$PR_NUMBER" \
  --jq '[([.labels[].name] | index("vitest:full") != null), ([.labels[].name] | index("playwright:full") != null)] | @tsv')
read -r vitest_full playwright_full <<< "$labels"
[[ "$vitest_full" =~ ^(true|false)$ && "$playwright_full" =~ ^(true|false)$ ]]
printf 'base=%s\nvitest-full=%s\nplaywright-full=%s\n' \
  "$base" "$vitest_full" "$playwright_full" >> "$GITHUB_OUTPUT"
