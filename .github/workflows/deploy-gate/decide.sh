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
# With no such artifact, the tested commit must be strictly ahead of each of the last five earlier
# successful runs of this workflow (a declined run also ends in success, so the newest one alone can
# carry an older SHA), and the paths still count as changed. A run at the tested commit itself is
# skipped unless an attempt of its <area>-deploy-intent job succeeded, so a passing Main tests retry can deploy after
# a run that declined on a failed gate. With no earlier run at all, build.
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
  candidates="- $deployed"
else
  # A declined run also ends in success, so the newest successful run can carry an older SHA than
  # the real last deploy. The tested commit must therefore be strictly ahead of each of the last
  # five earlier successful runs (distinct SHAs, at most five compares), not only the newest.
  candidates=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$WORKFLOW_FILE/runs?branch=main&status=success&per_page=6" \
    --jq '[.workflow_runs[] | select(.id != (env.SELF_RUN_ID | tonumber))][:5][] | "\(.id) \(.head_sha)"')
  if [ -z "$candidates" ]; then
    echo "No earlier run of this workflow; treating $TESTED_SHA as never deployed."
    [ "${MODE:-}" = recheck ] || emit true ''
    exit 0
  fi
  echo "No deploy recorded; checking ancestry against the last earlier successful runs."
fi

# decline <status> <baseline> ends the script for a tested commit that is not strictly ahead.
decline() {
  if [ "${MODE:-}" = recheck ]; then
    echo "::error::$TESTED_SHA is $1 relative to $2; a newer commit was already processed, so this run records no deploy intent."
    exit 1
  fi
  echo "$TESTED_SHA is $1 relative to $2; not deploying."
  emit false "$deployed"
  exit 0
}

seen=' '
while read -r run_id baseline; do
  [ -n "$baseline" ] || continue
  if [ "$baseline" = "$TESTED_SHA" ] && [ "$run_id" != - ]; then
    # A run at this very commit that declined (its tests gate failed) also ends in success but
    # deployed nothing; only one whose intent job succeeded makes the commit already deployed.
    # Any attempt that succeeded counts, as in dispatch-completed-deploy.yml.
    intent=$(gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$run_id/jobs?filter=all&per_page=100" \
      --jq '.jobs[] | select(.name == (env.AREA + "-deploy-intent") and .conclusion == "success") | "success"')
    [ -n "$intent" ] || continue
    decline identical "$baseline"
  fi
  case "$seen" in *" $baseline "*) continue ;; esac
  seen="$seen$baseline "
  status=$(gh api "repos/$GITHUB_REPOSITORY/compare/$baseline...$TESTED_SHA" --jq .status)
  [ "$status" = ahead ] || decline "$status" "$baseline"
done <<<"$candidates"
[ "${MODE:-}" = recheck ] && exit 0
emit true "$deployed"
