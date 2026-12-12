#!/usr/bin/env bash
HEAD_SHA="$(git rev-parse HEAD)"
BASE_SHA="$(git merge-base origin/main "$HEAD_SHA")"
echo "combined-base=$BASE_SHA" >> "$GITHUB_OUTPUT"
# A squash entry has one parent. Only narrow the range when both GitHub
# identifiers agree with that parent. Otherwise retain the combined queue.
if [[ "${QUEUE_ENTRY_ONLY:-}" == true ]]; then
  parent=$(git show -s --format=%P HEAD)
  if [[ "$parent" =~ ^[0-9a-f]{40}$ && "$parent" == "$EVENT_BASE" &&
    "$GITHUB_REF" =~ ^refs/heads/gh-readonly-queue/.+/pr-[0-9]+-${parent}$ ]]; then
    BASE_SHA="$parent"
  else
    echo "::warning::Could not verify squash queue parent, using combined queue range"
  fi
fi
{
  echo "base=$BASE_SHA"
  echo "head=$HEAD_SHA"
} >> "$GITHUB_OUTPUT"
