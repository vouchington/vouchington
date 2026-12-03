# Sharding

Shard jobs so every leaf job stays within its runtime budget. These are performance budgets
monitored by the scheduled issue audit, never `timeout-minutes` values or CI failure thresholds.
The repo favors fewer, longer-running shards over many short ones: build and startup overhead is
fixed per shard, so splitting further buys little wall-clock time while burning more runner
capacity.

The prep job resolves the shard count from the live checked-out suite, and a missing or nonpositive
count fails the prep job instead of falling back to a stale number. The registry holds each suite's
default files-per-shard value; the `TEST_BACKEND_UNIT_FILES_PER_SHARD` and `TEST_WEB_FILES_PER_SHARD`
repository variables override it, and `PLAYWRIGHT_SHARD_TOTAL` overrides the Playwright shard
count, so shards can be retuned from measured job times without a code change. A set variable wins
over the code default, so a code edit has no effect while it is set.

Backend-unit and Playwright shards run explicit file lists balanced by recorded time, not
`--shard=i/n`. Passing shards on `main` (the Nightly run) upload per-file durations, a `*-timings`
job merges them into one file. Backend-unit saves it as an Actions cache entry
(`backend-unit-timings-*`). Playwright saves it as the `playwright-timings` artifact (7 days,
refreshed by every Nightly with a passing shard): Actions cache entries can be evicted when the
repository cache is full, and an artifact cannot. The Playwright `shards` job downloads the artifact
of the newest Nightly run on main that has one, and the merge job runs when any shard passed,
keeping the previous timing of a spec whose shard failed. Each run's prep job assigns files with
`ci/assign-shards.mts`. Missing, stale (14 days) or thin (under half the files) timings fall back to
`--shard=i/n`, and Playwright prints a warning annotation when it does. Web, web-api and
web-integration stay count-based: web's shards are already balanced, and the other two run as one
shard.

The full-stack integration suite is matrix-capable so it can be split later without redesigning the
report and artifact contracts, but its build and setup dominate its runtime, so file-count fan-out
would only duplicate that work.

Playwright shards are sized from the runnable spec count with a per-spec time heuristic, not a
per-spec SLA. The step runs the suite through the published `vouchington-tooling` bounded runner
because `timeout-minutes` did not reap a hung Playwright process group, so a hung shard ran until
the job cap and GitHub dropped the log. The bounded runner kills the group and lets the step exit,
which keeps the failure log and failure artifacts.

No shard owns a singleton duty: pages-router, dependency, typecheck, build, and smoke checks live in
static jobs, and backend port allocation and smoke run in their own workflow.

Every Playwright, web and backend-unit shard ends with a `timeout-headroom` step. It warns, as annotations and a job summary and never as a failure, about slow tests and steps; `ci/timeout-headroom.mts` holds the thresholds. Test durations come from the shard JUnit report and use one timeout per suite, because per-test overrides are banned. Step durations come from the Actions jobs API. Keep the `test-timeout-seconds` input equal to the suite config.
