#!/usr/bin/env bash
# Decides whether a Main CI (<area>) run, triggered by a completed Main tests run, may build and
# publish. Writes two outputs to GITHUB_OUTPUT:
#   proceed  true only when the tests gate passed and the tested commit strictly descends from the
#            last deployed commit (so a re-run or late completion of an older run cannot roll back)
#   base     the last deployed commit: the head of the newest earlier successful run of this
#            workflow whose intent job succeeded; empty when there is none
# Inputs (environment): GH_TOKEN, GITHUB_REPOSITORY, GITHUB_OUTPUT, TESTS_RUN_ID, TESTS_CONCLUSION,
# TESTED_SHA, SELF_RUN_ID, WORKFLOW_FILE, INTENT_JOB, and GATE_JOB (empty: the whole Main tests run
# must have concluded success). This reads state once; it never waits.
set -euo pipefail

emit() {
  { echo "proceed=$1"; echo "base=$2"; } >> "$GITHUB_OUTPUT"
}

if [ -n "${GATE_JOB:-}" ]; then
  # The jobs list holds every attempt; the newest attempt of the gate job decides.
  gate=$(gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$TESTS_RUN_ID/jobs?filter=all&per_page=100" \
    --jq '.jobs[] | select(.name == env.GATE_JOB) | "\(.run_attempt) \(.conclusion)"' | sort -n | tail -n 1)
  gate_conclusion=${gate#* }
else
  gate_conclusion=$TESTS_CONCLUSION
fi
if [ "$gate_conclusion" != success ]; then
  echo "Tests gate did not succeed (${gate_conclusion:-missing}); not deploying $TESTED_SHA."
  emit false ''
  exit 0
fi

base=''
candidates=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$WORKFLOW_FILE/runs?status=success&event=workflow_run&branch=main&per_page=100" \
  --jq '[.workflow_runs[] | select(.id < (env.SELF_RUN_ID | tonumber))][:50][] | "\(.id) \(.head_sha)"')
while read -r run_id run_sha; do
  [ -n "$run_id" ] || continue
  intent=$(gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$run_id/jobs?filter=latest&per_page=100" \
    --jq '.jobs[] | select(.name == env.INTENT_JOB and .conclusion == "success") | .id')
  if [ -n "$intent" ]; then
    base=$run_sha
    break
  fi
done <<<"$candidates"

if [ -z "$base" ]; then
  echo "No earlier deployed run; treating $TESTED_SHA as changed."
  emit true ''
  exit 0
fi

status=$(gh api "repos/$GITHUB_REPOSITORY/compare/$base...$TESTED_SHA" --jq .status)
if [ "$status" != ahead ]; then
  echo "$TESTED_SHA is $status relative to the last deployed $base; not deploying."
  emit false "$base"
  exit 0
fi
emit true "$base"
