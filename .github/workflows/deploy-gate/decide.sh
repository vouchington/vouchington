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
# With no such artifact, the baseline is the commit of the newest earlier successful run of this
# workflow whose <area>-deploy-intent job succeeded on any attempt (a declined run also ends in
# success, so the newest run alone can carry an older SHA), found within the newest 100 runs, and
# the paths still count as changed. Earlier runs but none qualifying: decline (fail closed). With no
# earlier run at all, build.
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

# decline <reason> ends the script for a tested commit that may not deploy.
decline() {
  if [ "${MODE:-}" = recheck ]; then
    echo "::error::$1; a newer commit was already processed, so this run records no deploy intent."
    exit 1
  fi
  echo "$1; not deploying."
  emit false "$deployed"
  exit 0
}

# The baseline is one commit and the tested commit must be strictly ahead of it.
if [ -n "$deployed" ]; then
  baseline=$deployed
else
  # A declined run also ends in success and carries whatever SHA it was given, so the newest
  # successful run is not the last deploy. Walk the successful runs newest-first (one page, at most
  # 100) and take the first whose <area>-deploy-intent job succeeded on any attempt (as in
  # dispatch-completed-deploy.yml): that run deployed, so its commit is the baseline.
  earlier=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$WORKFLOW_FILE/runs?branch=main&status=success&per_page=100" \
    --jq '.workflow_runs[] | select(.id != (env.SELF_RUN_ID | tonumber)) | "\(.id) \(.head_sha)"')
  if [ -z "$earlier" ]; then
    echo "No earlier run of this workflow; treating $TESTED_SHA as never deployed."
    [ "${MODE:-}" = recheck ] || emit true ''
    exit 0
  fi
  echo "No deploy recorded; looking for the newest earlier run whose deploy intent succeeded."
  baseline=''
  while read -r run_id run_sha; do
    [ -n "$run_sha" ] || continue
    intent=$(gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$run_id/jobs?filter=all&per_page=100" \
      --jq '.jobs[] | select(.name == (env.AREA + "-deploy-intent") and .conclusion == "success") | "success"')
    if [ -n "$intent" ]; then
      baseline=$run_sha
      break
    fi
  done <<<"$earlier"
  # Earlier runs exist but none within the page recorded an intent. A quiet area (its intent job
  # runs only when its paths changed) can fall out of the newest 100 runs, and a decline never
  # records an intent, so declining outright would block the area forever. The real last deploy is
  # unknown, so use the newest earlier run at a different commit as the baseline: the tested commit
  # must be strictly ahead of it, so a re-run of an old run cannot overwrite a newer deploy. A run
  # at the tested commit itself is skipped: it declined (no intent), and comparing the commit to
  # itself would decline every retry. With no other run left the commit counts as never deployed.
  if [ -z "$baseline" ]; then
    while read -r _ run_sha; do
      if [ -n "$run_sha" ] && [ "$run_sha" != "$TESTED_SHA" ]; then
        baseline=$run_sha
        break
      fi
    done <<<"$earlier"
    if [ -z "$baseline" ]; then
      echo "No earlier run in the newest 100 has a successful $AREA-deploy-intent job or a different commit; treating $TESTED_SHA as never deployed."
      [ "${MODE:-}" = recheck ] || emit true ''
      exit 0
    fi
    echo "No earlier run in the newest 100 has a successful $AREA-deploy-intent job; using the newest earlier run at another commit, $baseline, as the baseline."
  fi
fi

status=$(gh api "repos/$GITHUB_REPOSITORY/compare/$baseline...$TESTED_SHA" --jq .status)
[ "$status" = ahead ] || decline "$TESTED_SHA is $status relative to $baseline"
[ "${MODE:-}" = recheck ] && exit 0
emit true "$deployed"
