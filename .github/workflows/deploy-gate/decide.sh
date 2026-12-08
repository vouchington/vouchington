#!/usr/bin/env bash
# Decides whether a Main CI (<area>) run, triggered by a completed Main tests run, may build and
# publish. Writes two outputs to GITHUB_OUTPUT:
#   proceed  true only when the tests gate passed and the tested commit strictly descends from the
#            last processed commit (so a re-run or late completion of an older run cannot roll back)
#   base     the last deployed commit, for the caller's path filter; empty means the area counts as
#            changed (no deploy has been recorded)
# The last deployed commit is the head_sha of the run that uploaded the newest valid
# `deploy-intent-<area>` artifact. The artifact's JSON is never trusted for the SHA: the entry must
# be unexpired, from main, and from a run of this very workflow triggered by workflow_run.
# With no such artifact, the ancestry baseline is the newest earlier successful run of this
# workflow instead, and the paths still count as changed. With no earlier run at all, build.
# The baseline must come from a run that completed successfully: a run that uploaded its intent
# artifact and then failed was never dispatched, so it cannot stand for "deployed".
# With MODE=recheck (the intent job, before it records intent) only the baseline lookup and the
# compare run, and the script fails unless the tested commit is still strictly ahead. A retried
# publish after a newer run has deployed therefore never records intent.
# Inputs (environment): GH_TOKEN, GITHUB_REPOSITORY, GITHUB_OUTPUT, TESTS_RUN_ID, TESTS_CONCLUSION,
# TESTED_SHA, SELF_RUN_ID, WORKFLOW_FILE, AREA, and GATE_JOB (empty: the whole Main tests run must
# have concluded success). This reads state once; it never waits.
set -euo pipefail

emit() {
  { echo "proceed=$1"; echo "base=$2"; } >> "$GITHUB_OUTPUT"
}

if [ "${MODE:-}" = recheck ]; then
  gate_conclusion=success
elif [ -n "${GATE_JOB:-}" ]; then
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

deployed=''
artifacts=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=deploy-intent-$AREA&per_page=10" \
  --jq '.artifacts[] | select(.expired == false and .workflow_run.head_branch == "main") | "\(.workflow_run.id) \(.workflow_run.head_sha)"')
while read -r run_id run_sha; do
  [ -n "$run_id" ] || continue
  source_run=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run_id" --jq '"\(.path) \(.event) \(.status) \(.conclusion)"')
  if [ "$source_run" = ".github/workflows/$WORKFLOW_FILE workflow_run completed success" ]; then
    deployed=$run_sha
    break
  fi
done <<<"$artifacts"

if [ -n "$deployed" ]; then
  baseline=$deployed
else
  baseline=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$WORKFLOW_FILE/runs?branch=main&status=success&per_page=5" \
    --jq '[.workflow_runs[] | select(.id != (env.SELF_RUN_ID | tonumber))][0].head_sha // empty')
  if [ -z "$baseline" ]; then
    echo "No earlier run of this workflow; treating $TESTED_SHA as never deployed."
    [ "${MODE:-}" = recheck ] || emit true ''
    exit 0
  fi
  echo "No deploy recorded; checking ancestry against the newest earlier run $baseline."
fi

status=$(gh api "repos/$GITHUB_REPOSITORY/compare/$baseline...$TESTED_SHA" --jq .status)
if [ "${MODE:-}" = recheck ]; then
  if [ "$status" != ahead ]; then
    echo "::error::$TESTED_SHA is $status relative to $baseline; a newer commit was already processed, so this run records no deploy intent."
    exit 1
  fi
  exit 0
fi
if [ "$status" != ahead ]; then
  echo "$TESTED_SHA is $status relative to $baseline; not deploying."
  emit false "$deployed"
  exit 0
fi
emit true "$deployed"
