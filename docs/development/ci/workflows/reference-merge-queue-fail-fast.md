# Merge Queue Fail Fast

## Why it is shaped this way

- **Cancel only on the suite's own failure.** A cancel job must react to its suite's result, not to
  any upstream failure. An unrelated failed check would otherwise cancel suites that did nothing
  wrong.
- **The gate still runs after a cancel.** A cancelled merge-group run must still evaluate its gate so
  the gate reads the failed job and the queue ejects the entry as a CI failure rather than as a
  silent cancellation. Pull-request runs keep ordinary cancellation behavior.
- **Write access is confined to checkout-free cancel jobs.** Cancelling needs a token with
  `actions: write`, and job permissions cannot depend on the event. Granting it to a suite job would
  hand a write token to pull-request-controlled code (checked-out scripts and local actions) on
  same-repository pull requests. A
  separate job with no checkout runs no repository code, so its write grant never meets
  pull-request-controlled content, and every suite job keeps the permissions it had.
- **The cost of a separate job.** It fires when the called suite workflow finishes (all its shards),
  so runner waits inside the suite delay cancellation. On merge groups, EXPLAIN stops sibling
  shards on failure and skips its internal result job when the seed or matrix already failed.
  The failed producer fails the reusable workflow directly. Unexpected skips still reach the
  result job. The required backend gate still waits for all its dependencies to settle.
- **The nightly ceiling is not a grant.** A caller statically caps the permissions of the workflow
  it calls, so the nightly caller must allow the write scope for the area callers. Suite jobs
  declare their own narrower permissions, so the ceiling grants them nothing.

## Static failure cancels the other required workflows

A suite's own cancel job ends only its own run. It cannot stop Backend and Web, Tooling, Lambdas or
Cloudflare Worker, which would otherwise run on after a Static failure until the queue's dequeue
cleanup. Static is the one failure that is cheap to detect and expensive to wait out, so only
Static does this. A failure that starts in another workflow keeps the per-run behavior above.

- **Trigger.** `stop-sibling-workflows` in `static.yml` runs on a `merge_group` event when
  `static-code-analysis` fails. Static's own required check still fails, so Static stays the
  recorded cause. The siblings' gates still run after the cancel and fail.
- **Scope.** The job lists runs through the REST runs API with `event=merge_group` and the
  entry's `head_sha`, then keeps only runs on the same `gh-readonly-queue/...` branch, in
  `backend-web.yml`, `tooling.yml`, `lambdas.yml` or `cloudflare-worker.yml`, that are still
  queued or running, other than its own run. Other queue entries have another SHA and branch, and
  pull-request, main and nightly runs have another event, so none are matched.
- **Order.** Static's own self-cancel job waits for this job, because cancelling the Static run
  first would kill it before it reaches the siblings. It still runs if this job fails.
- **Permissions.** The job has `actions: write`, checks out nothing and runs no repository code. The
  SHA and branch come from the merge-group event and reach the script through `env:`.
- **Races.** HTTP 409 (already finished or cancelled) is ignored. Any other cancel error fails
  the job after the remaining runs are tried.
- **Siblings that fail first.** They keep the per-run cancel behavior only; this job reacts to
  Static alone.

## Edge cases and triage

- **Cancel races a finished run.** The request can land after the run completed, or a sibling cancel
  already cancelled it. GitHub answers HTTP 409, which the step ignores. Any other
  error fails the cancel job and shows in the run.
- **Results after cancelling.** The suite job that failed keeps `failure`. Jobs still running become
  `cancelled`, including sibling suites and the cancel job itself. Triage must read the failed jobs
  of the run, and for a `cancelled` job its failed step, not the run conclusion.
- **Job timeouts.** A timed-out suite ends as `cancelled`, not `failure`, so no cancel runs and that
  entry waits as before.
- **Re-run of failed jobs.** A re-run starts a new attempt of the same run and event, so a
  merge-group re-run can cancel again on a second failure.
- **Dead entries.** [Cancel Replaced and Cancel Dequeued Merge Group Runs](reference-merge-queue-run-cancellation.md)
  cancel runs of entries that are rebuilt or leave the queue. Their cancelled runs now also run the
  gate, which fails; the entry is already out, so that is one short job. Their guard that keeps a
  run holding a `failure` job also keeps the runs this change cancels.
- **Pull requests.** A pull-request run is never cancelled this way. Authors want every failure from
  one run, and a pull-request token never holds the write scope anywhere else.
