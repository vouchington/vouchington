#!/usr/bin/env bash
# Decides whether a Main CI (<area>) run, triggered by a completed Main tests run, may build and
# publish. Writes two outputs to GITHUB_OUTPUT:
#   proceed  true only when the tests gate passed and the tested commit strictly descends from the
#            last processed commit (so a re-run or late completion of an older run cannot roll back)
#   base     the last deployed commit, for the caller's path filter; empty means the area counts as
#            changed (the built commit of the last deploy is unknown)
# The last deployed commit is the one built by the run that uploaded the newest valid
# `deploy-intent-<area>` artifact. The artifact's JSON is never trusted for the SHA: the entry must
# be unexpired, from main, and from a run of this very workflow triggered by workflow_run.
# A run's built commit comes from its display_title, which its `run-name` ends with
# (`deploy <github.event.workflow_run.head_sha>`). GitHub evaluates run-name from the default
# branch's workflow file when it creates the run, so nothing the run builds can change it. The run's
# own head_sha is main's tip at that moment, often a newer commit that was never built. For a title
# without a full SHA (runs from before their workflow had a run-name) the head_sha stands in: it is
# never older than the built commit, so it cannot allow a rollback, a newer commit still gets past
# it, and the paths count as changed.
# With no such artifact, the baseline is the commit of the last successful <area>-deploy-intent
# job completion on any attempt, among the newest 100 successful runs of this workflow. If none
# recorded intent, the baselines are the newest 10 different commits those runs built, other than
# the tested one, and the tested commit must be ahead of each: a re-run of an old Main tests run
# makes a new run for an old commit, so the newest run alone does not bound what was deployed.
# With no baseline, build. In every fallback case the paths still count as changed.
# With MODE=recheck (the intent job, before it records intent) only the baseline lookup and the
# compare run, and the script fails unless the tested commit is still strictly ahead. A retried
# publish after a newer run has deployed therefore never records intent.
# Inputs (environment): GH_TOKEN, GITHUB_REPOSITORY, GITHUB_OUTPUT, TESTS_RUN_ID, TESTS_CONCLUSION,
# TESTED_SHA, SELF_RUN_ID, WORKFLOW_FILE, AREA, and GATE_JOB (empty: the whole Main tests run must
# have concluded success). The gate never polls. It retries a read once on HTTP 5xx.
set -euo pipefail

# Buffer each GET so a failed paginated read cannot leak partial results into the retry.
read_dir=$(mktemp -d)
trap 'rm -rf "$read_dir"' EXIT
github_get() {
  if gh api --method GET "$@" > "$read_dir/body" 2> "$read_dir/error"; then
    cat "$read_dir/body"
    return
  fi
  cat "$read_dir/error" >&2
  grep -Eq '^gh: (HTTP 5[0-9]{2}|.*\(HTTP 5[0-9]{2}\))$' "$read_dir/error" || return 1
  gh api --method GET "$@" > "$read_dir/body" || return 1
  cat "$read_dir/body"
}

# `commit`: the run's built commit and 1, or its head_sha and 0 when the title does not name one.
jq_commit='def commit: (((.display_title // "") | capture(" deploy (?<sha>[0-9a-f]{40})$") | .sha + " 1") // (.head_sha + " 0"));'

emit() {
  { echo "proceed=$1"; echo "base=$2"; } >> "$GITHUB_OUTPUT"
}

if [ "${MODE:-}" = recheck ]; then
  gate_conclusion=success
elif [ -n "${GATE_JOB:-}" ]; then
  # The jobs list holds every attempt; the newest attempt of the gate job decides.
  gate=$(github_get --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$TESTS_RUN_ID/jobs?filter=all&per_page=100" \
    | jq -r '.jobs[] | select(.name == env.GATE_JOB) | "\(.run_attempt) \(.conclusion)"' | sort -n | tail -n 1)
  gate_conclusion=${gate#* }
else
  gate_conclusion=$TESTS_CONCLUSION
fi
if [ "$gate_conclusion" != success ]; then
  echo "Tests gate did not succeed (${gate_conclusion:-missing}); not deploying $TESTED_SHA."
  emit false ''
  exit 0
fi

# `baselines` are the commits the tested one must be ahead of; `deployed` is the path filter's base.
deployed=''
baselines=''
artifacts=$(github_get "repos/$GITHUB_REPOSITORY/actions/artifacts?name=deploy-intent-$AREA&per_page=10" \
  | jq -r '.artifacts[] | select(.expired == false and .workflow_run.head_branch == "main") | .workflow_run.id')
while read -r run_id; do
  [ -n "$run_id" ] || continue
  source_run=$(github_get "repos/$GITHUB_REPOSITORY/actions/runs/$run_id" \
    | jq -r "$jq_commit"' "\(.path) \(.event) \(.status) \(.conclusion) \(commit)"')
  read -r path event status conclusion commit built <<<"$source_run"
  if [ "$path $event $status $conclusion" = ".github/workflows/$WORKFLOW_FILE workflow_run completed success" ]; then
    baselines=$commit
    [ "$built" = 0 ] || deployed=$commit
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

# The tested commit must be strictly ahead of every baseline.
if [ -z "$baselines" ]; then
  # Reruns keep their original position in the run list. The completed run's update time bounds
  # its job completion times from above, so visit runs in update order and stop once no remaining
  # run can match the best intent completion. Use the actual job timestamps to pick the winner.
  earlier=$(github_get "repos/$GITHUB_REPOSITORY/actions/workflows/$WORKFLOW_FILE/runs?branch=main&status=success&per_page=100" \
    | jq -r "$jq_commit"' .workflow_runs[] | select(.id != (env.SELF_RUN_ID | tonumber)) | "\(.updated_at | fromdateiso8601) \(.id) \(commit)"')
  if [ -z "$earlier" ]; then
    echo "No earlier run of this workflow; treating $TESTED_SHA as never deployed."
    [ "${MODE:-}" = recheck ] || emit true ''
    exit 0
  fi
  echo "No deploy intent artifact found; looking for the last successful deploy intent completion."
  latest_intent_completion=0
  by_update_time=$(sort -s -k1,1nr <<<"$earlier")
  while read -r updated_at run_id commit _; do
    [ "$updated_at" -ge "$latest_intent_completion" ] || break
    intent_completions=$(github_get --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$run_id/jobs?filter=all&per_page=100" \
      | jq -r '.jobs[] | select(.name == (env.AREA + "-deploy-intent") and .conclusion == "success") | .completed_at | fromdateiso8601')
    while read -r completed_at; do
      if [ -n "$completed_at" ] && [ "$completed_at" -gt "$latest_intent_completion" ]; then
        latest_intent_completion=$completed_at
        baselines=$commit
      fi
    done <<<"$intent_completions"
  done <<<"$by_update_time"
  # Earlier runs exist but none within the page recorded an intent. A quiet area (its intent job
  # runs only when its paths changed) can fall out of the newest 100 runs, and a decline never
  # records an intent, so declining outright would block the area forever. The real last deploy is
  # unknown, so require the tested commit to be ahead of what the newest earlier runs built: a
  # re-run of an old run cannot then overwrite a newer deploy, and a newer commit still gets past.
  # A run at the tested commit itself is skipped: it declined (no intent), and comparing the commit
  # to itself would decline every retry. With no other run left the commit counts as never deployed.
  if [ -z "$baselines" ]; then
    count=0
    while read -r _ _ commit _; do
      [ "$count" -lt 10 ] || break
      [ -n "$commit" ] && [ "$commit" != "$TESTED_SHA" ] || continue
      case " $baselines " in *" $commit "*) continue ;; esac
      baselines="${baselines:+$baselines }$commit"
      count=$((count + 1))
    done <<<"$earlier"
    if [ -z "$baselines" ]; then
      echo "No earlier run in the newest 100 has a successful $AREA-deploy-intent job or a different commit; treating $TESTED_SHA as never deployed."
      [ "${MODE:-}" = recheck ] || emit true ''
      exit 0
    fi
    echo "No earlier run in the newest 100 has a successful $AREA-deploy-intent job; using the commits of the newest earlier runs as baselines: $baselines"
  fi
fi

for baseline in $baselines; do
  status=$(github_get "repos/$GITHUB_REPOSITORY/compare/$baseline...$TESTED_SHA" | jq -r .status)
  [ "$status" = ahead ] || decline "$TESTED_SHA is $status relative to $baseline"
done
[ "${MODE:-}" = recheck ] && exit 0
emit true "$deployed"
