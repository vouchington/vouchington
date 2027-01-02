#!/usr/bin/env bash
set -euo pipefail

case "$RESULT" in
  inconclusive) echo '::warning::Inconclusive cache sample. Keeping the previous issue state.'; exit 0 ;;
  healthy|failed) ;;
  *) exit 1 ;;
esac

title="Public cache reuse failed on $GITHUB_JOB"
issues="repos/$GITHUB_REPOSITORY/issues"
existing=$(gh api --method GET "$issues" -f state=open -f labels=testing -f creator='github-actions[bot]' \
  -f per_page=100 --paginate --jq ".[] | select(.pull_request == null and .title == \"$title\") | .number")
if [[ "$RESULT" == healthy ]]; then
  if [[ -n "$existing" ]]; then
    gh api --silent --method PATCH "$issues/$existing" -f state=closed -f state_reason=completed
  fi
  exit 0
fi

body="Three failed pairs on the same route and audience. $SAMPLES

See docs/operations/cloudflare-worker-staging-auth.md and the Public cache reuse workflow."
if [[ -n "$existing" ]]; then
  gh api --silent --method PATCH "$issues/$existing" -f "body=$body"
else
  gh api --silent --method POST "$issues" -f "title=$title" -f "body=$body" -f 'labels[]=testing'
fi
echo '::error::Repeated public cache failure. See the testing issue.'
exit 1
