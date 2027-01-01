# CI Reference

Why CI is shaped the way it is. Workflow YAML is the source of truth for triggers, jobs, and
dependencies; `pnpm run ci:topology --format mermaid` renders the exact graph. For local commands see
[tests.md](tests.md), and for the rest of the CI docs see the [CI documentation index](ci/README.md).

## Budgets and cost

CI is expensive, including GitHub Actions cache storage. Artifacts expire after 7 days, set by
`retention-days` on every upload and enforced by the
[workflow policy](../../.no-mistakes/rules/policies/github-actions.yml). No sweep deletes them
earlier, because artifact storage for a public repository has no net cost. Reconsider this if the
repository becomes private. The scheduled
[cleanup-artifacts.yml](../../.github/workflows/cleanup-artifacts.yml) workflow only checks the
Actions cache budget and prunes superseded caches.

Merge-group GHCR publication and provenance attestation are advisory: a registry outage must not
eject unrelated queued PRs, so those steps warn instead of failing the group. Everything that
validates the image (build, smoke, Trivy) still gates. The cost moves to main, where the resolver
treats an image that is absent or lacks verifiable provenance as missing and rebuilds and attests it
before the `Main CI` success that releases deploys. A pushed but unattested image is never reused.

[GHCR Cleanup](../../.github/workflows/ghcr-cleanup.yml) uses the full history of main to decide
which image versions to keep. It interleaves deletions across packages so they share one budget
for deletion count and elapsed time per run. The workflow defines the limits and package list.
Dispatch it with `apply` unchecked to preview the batch and see how many eligible versions remain
in each package.

### pnpm install retries

The setup deadline covers Node.js and pnpm downloads and installation. Output, network
bytes or disk writes reset the 15-second idle timer. A progressing install can use the
remaining deadline, leaving too little time for a retry.

After a stall or transient network error, setup-node-pnpm v7 requires room for a typical
20-second install. With a 45-second deadline, an initially silent install leaves room for
a retry if downloads take at most seven seconds. That budget includes 15 seconds of silence,
two one-second shutdown intervals and a one-second backoff.

## Principles

- Toolchains downloaded from GitHub Releases at job start (Node via `actions/setup-node`, gitleaks,
  mise tools) fail whole jobs when Releases is slow, and a merge-group failure ejects an unrelated
  entry. A job that runs only dependency-free scripts on `ubuntu-slim` uses the image's built-in Node
  (above `engines`) and has no `setup-node` step; keep it that way.
- To compare Bun lint with Oxlint on the same revision, run
  `gh workflow run static-code-analysis.yml --ref <branch> -f compare_bun_lint=true`.
  Compare the **Lint shard** steps for each pair of jobs. Both linters check types and fail on
  warnings. Pull requests, merge groups and scheduled runs use the two Bun lint shards.
  Run `bun lint --no-script --type-aware --max-warnings=0` locally. Without `--no-script`,
  Bun runs the full root lint script. The manual comparison adds the two Oxlint jobs.
  Keep the JavaScript plugins installed. Bun still loads them from the Oxlint configs.
- `static-code-analysis.yml` uses `bun check` for its TypeScript projects. CI installs Bun with
  `oven-sh/setup-bun` at the version pinned in `.mise.toml` for local development.
  `backend-web.yml` and `nightly.yml` also run `pnpm --dir backend run typecheck:bun`. This checks
  the full backend with Bun declarations from `backend/tsconfig.bun.json`, including files outside
  the three executable entry points. The backend smoke job compiles all three with AOT.
- Image workflows build validation-local images with no remote layer cache (backend, native and web),
  so they stay cheap and reproducible. Every measured variant (GHA cache, registry cache at mode=max
  and mode=min, a cached `deps` stage) cost more merge-group time than it saved pull requests; the
  measurements are in #7298. The one exception is the web image's Alpine upgrade layer: a main
  push writes it to its own GHA scope and builds only read it, so an Alpine CDN outage cannot
  eject a merge-queue batch. Private infrastructure owns production image publication.
- The pin guard checks only the 40-hex shape: when pinning from an annotated tag,
  resolve the commit with `<tag>^{commit}`, not the tag object's SHA, or Actions cannot load it.
- Before changing workflow behavior around a third-party tool, prove the current upstream state
  first: read the release notes and inspect the exact failing run,
  and record the observation in the PR. Disabling an expensive feature such as TurboSnap or
  `onlyChanged` is a cost, coverage, and runtime tradeoff that the PR must state.

## Diagnosing a stalled checkout

Look at the last `git fetch` in the checkout log. If Git reports `Operation too slow`, the
HTTP transfer fell below `GIT_HTTP_LOW_SPEED_LIMIT` (1000 bytes per second) for
`GIT_HTTP_LOW_SPEED_TIME` (15 seconds). Git averages the speed, so a stall partway through
a pack can take longer to detect. Checkout waits 10–20 seconds before retrying if the step
still has time. Silence until the one-minute timeout does not identify a phase.

A 5-byte keepalive about every 5 seconds averages about 1 byte per second, so the old
limit of 1 byte per second could miss a stalled download. In a
[local server test](https://github.com/vouchington/vouchington/issues/10873#issuecomment-8195102411),
Git sometimes waited the full minute at that limit. At 1000 bytes per second it stopped
after about 16 seconds. The CI traces omit response bodies, so we can only infer that
keepalives caused the same delay in CI.

In the first five readable stalls in [#10873](https://github.com/vouchington/vouchington/issues/10873),
both attempts received response headers. The connection and TLS handshake had succeeded,
but the headers alone cannot tell us whether the transfer finished.

While #10873 is open, selected jobs show **Report checkout phases** after a failed
first attempt, even if the retry recovered. In a local Git 2.53 loopback test, a full
accept queue showed only `Trying`. Unanswered TLS added `GnuTLS priority`. A silent
server after TLS showed `SSL connection using` and a request without response headers.
Markers vary by TLS backend. A missing marker is inconclusive.

Tracing also covers Playwright `shards` and `typecheck-bun`. In the sample starting
December 29 at 11:30 UTC, these jobs stalled in 3 of 37 and 2 of 28 runs respectively.
`static-types-backend` stalled in 2 of 15 runs. Tracing there is pending
[an upstream typecheck detection fix](https://github.com/jongleberry/no-mistakes/issues/10725).
Both checkout attempts hung in Playwright jobs
[162500214203](https://github.com/vouchington/vouchington/actions/runs/52523690635/job/162500214203)
and [162506328987](https://github.com/vouchington/vouchington/actions/runs/52525355475/job/162506328987).
The second failure removed a PR from the merge queue. The already traced
`playwright-tests` and `explain-analyze` jobs had no stalls in 421 runs combined.

Each sampled attempt sets [Git tracing](https://git-scm.com/docs/git#Documentation/git.txt-GITTRACECURL)
only during checkout. `GIT_TRACE_CURL` writes to runner temp, `GIT_TRACE_CURL_NO_DATA`
omits bodies and `GIT_TRACE_REDACT` keeps redaction enabled. The report prints only
fixed labels and numbers. Never print or upload the files, which can include URLs and headers.

[The reporter](../../ci/checkout-phases.awk) lists requests in order. Times are seconds
from the first trace entry to the request (`sent`), first response header (`header`),
curl leaving the connection intact (`done`) and final trace entry (`last`). A value
of -1 means unobserved. Compare `last` with the step duration to spot silence.

On a persistent connection, a header without `done` suggests the response had not
finished. A final `done` followed by silence points to Git after the transfer.
`low_speed` marks an abort. `closing` marks a connection closing, which can also
happen after a successful response when curl cannot reuse the connection.
Neither counts as `done`.

If checkout leaves no script, the step tries to read just the reporter at the run SHA
through the GitHub API. If that fails too, the original checkout failure stands.

Workflows that run checkout here set both low-speed variables, including both checkouts in Lint Links.
Gitleaks and pnpm Dedupe run checkout in reusable workflows that do not inherit
limits from the caller, so those workflows set the same limits themselves. Update
`.github/tooling.yml` and both Lint Links refs alongside the tooling action and workflow
pins when adopting a release.
The range fetches in `main-tests-compute-plans.sh` and
`test-plan-prepare-range.sh` inherit the same limits without checkout's retry. If a slow
fetch repeatedly fails, check for long pack preparation. Even five-byte keepalives every
five seconds can fall below the threshold as Git samples the transfer.

## Pull request and merge queue test selection

[Backend and Web CI](../../.github/workflows/backend-web.yml) computes one Vitest plan and one
Playwright plan in a shared job. The area filters still decide which suites are eligible, and
the required `backend` and `web` checks report even when their area or a selected suite is empty.
A planner failure, timeout, or framework fallback runs the affected full suite.

Use `vitest:full` or `playwright:full` to force the corresponding full suites. The planner reads
the current PR labels, including on reruns. In the merge queue, it reads labels from the PR named
in the queue ref. Label changes take effect on the next run or rerun.

The planning job uploads `test-plan-report` with the run and attempt, the files each planner
analyzed, planner wall times, fallback trigger files, and the files in each subset plan.
`selectionMode` describes the planner's result. `selectedBySuite` counts the files the planner
selected for each suite before area filters apply and is null when the gate requests full
suites. When a credentialed path filter matches, CI runs the full credentialed suite regardless
of the recorded count. A rerun replaces the raw report for the same run.
Historical shadow reports measured later test outcomes against full-suite JUnit artifacts.
The gate report records the plan at selection time.

## Static first on pull requests

On pull requests, static analysis must pass before the expensive suites start. These include
backend unit, EXPLAIN, Playwright and the web, web API, web integration and Storybook
shards. Cheap jobs (`changes`, `plan`, `prepare-postgres`, the area static checks and the module
suites) start at once. A job cannot `needs:` a job in another workflow, so
[Backend and Web CI](../../.github/workflows/backend-web.yml) calls
[`static-code-analysis.yml`](../../.github/workflows/static-code-analysis.yml) as `static-analysis`
on pull requests, and the `static-gate` job there reports the required `static` check. The
[Static](../../.github/workflows/static.yml) workflow declares a pull request trigger that matches
no base branch, so the check reports once. On merge groups, Static runs alongside Backend and Web
and reports `static`, while `static-gate` is skipped under a different name. On passing pull requests,
the gated suites wait for analysis even when they could have run in parallel.

## Main tests and Nightly

[`main-tests.yml`](../../.github/workflows/main-tests.yml) runs every full backend and web suite on
every push to `main`, so main is the net that catches a flake or a regression a pull request did not
run. Each suite has its own concurrency group and never cancels a running suite: per suite one run
executes and at most one waits, and a newer push replaces the waiting run. The cost is that under a
burst a suite's next run covers several commits, so a red suite names a range, not one commit. The
trade is deliberate: the wall time and throughput of a burst matter more than runner minutes, and
one queue per suite keeps a slow suite from holding up the others. The shared database prepare has its own group too, so prepares run one at a time and the database suites are released one run at a time. A run that arrives while another is pending replaces it, in arrival order rather than commit order, and its database suites are skipped; the next run covers that range. The residual risk is two runs reaching the group within seconds in the wrong order, which leaves the newest commit untested by the database suites until a later push; GitHub offers no commit-ordered queue. Runs from other branches use their own groups, so a manual dispatch never displaces main. The run uses no secrets and
publishes no coverage; native image validation stays with `main-backend.yml`.

Every push also gets a `plan` job, in no concurrency group so a burst still records each commit. It
runs `no-mistakes tests plan` for Vitest and Playwright from the push's `before` to its head and
uploads the `test-plan-main` artifact (`test-plan-main.json`: the sha, the `before`, and per
framework whether the planner fell back and the selected files). A planner error, a missing or
all-zero `before`, and a `before` that is not an ancestor all record a fallback, meaning every file.
The artifact lets a later check compare what the planner would have skipped with what failed, which
is the evidence for gating pull requests on selection. No suite waits for the job.

It also owns what only a full run can do. The backend-unit and Playwright shard timings are saved
there as artifacts (`backend-unit-timings`, `playwright-timings`), because only a full run times
every file. An artifact is not evicted when the repository Actions cache fills up, which the old
backend-unit cache entry was (#7325). The query-profile baseline check needs every shard's hits, so
it runs wherever backend-unit runs in full.

Five sentinel jobs, `backend-deploy-gate`, `web-deploy-gate`, `cloudflare-worker-deploy-gate`,
`lambdas-deploy-gate` and `storybook-deploy-gate`, each `needs` exactly one area's suites (backend:
modules, unit, postgres-schema, smoke, explain-analyze; web: vitest, api, integration, Playwright;
the Worker, Lambdas and Storybook suites run here too). A sentinel succeeds only when every suite
of its area passed and is skipped when one failed or was replaced while pending. A red suite
therefore blocks only its own area's deploy. Docs Publish and Sync Articles have no suite and gate
on the whole run concluding `success`.

## Deploys wait for the area's tests

All deploys on main happen after tests pass (#7548). Each deploy route keeps its workflow name and
file, so vouchington-infra still recognises it, but triggers on `workflow_run` of `Main tests`
instead of `push`:

```mermaid
flowchart LR
  push[push to main] --> tests[Main tests<br/>suites and deploy-gate sentinels]
  tests -->|workflow_run completed| area["Main CI (area)<br/>gate, paths, build at tested SHA, intent"]
  area -->|workflow_run completed| dispatch[Dispatch completed deploy]
  dispatch -->|repository_dispatch| infra[vouchington-infra]
```

Routes: `main-backend.yml`, `main-web.yml`, `main-cloudflare-worker.yml`, `main-lambdas.yml`,
`main-storybook.yml`, `docs-publish.yml` and `sync-articles.yml`. Each run:

1. **Trust.** Only a `push` run of Main tests on `main` from this repository counts.
2. **Gate and ancestry** ([`deploy-gate/decide.sh`](../../.github/workflows/deploy-gate/decide.sh),
   in the `gate` job, which builds nothing). The area's sentinel in that Main tests run must have
   concluded `success` (newest attempt of the job); for Docs and Articles the whole run must have.
   The last deployed commit is the one built by the run that uploaded the newest valid
   `deploy-intent-<area>` artifact: unexpired, from `main`, and from a run of this same workflow
   triggered by `workflow_run` whose latest attempt completed successfully (a run that uploaded
   intent and then failed was never dispatched, so it is not a baseline). The artifact's JSON is never trusted for the SHA, and nothing is
   read from staging or infra. A run's built commit is read from its `display_title`: every route's
   `run-name` ends in `deploy <github.event.workflow_run.head_sha>`, which GitHub evaluates from the
   default branch's workflow file when it creates the run, so the commit being built cannot change
   it. The run's `head_sha` is main's tip at that moment and can be a newer commit that was never
   built. A title without a full SHA (a run from before its workflow had a `run-name`) falls back to
   that `head_sha`, which is never older than the built commit: it cannot allow a rollback, the next
   newer commit gets past it, and the paths count as changed. The tested commit must be strictly
   `ahead` of the built commit by the compare API.
   A re-run or late completion of an older Main tests run is `behind`, `identical` or `diverged`,
   so it builds nothing and cannot roll staging back. A run that declines still ends as
   `success`, with the intent job skipped. With no valid artifact the baseline is the newest
   earlier successful run of the same workflow, within the newest 100, whose intent job succeeded on
   any attempt (a declined run also ends in `success` and deployed nothing, so a skipped intent
   disqualifies it), and the paths count as changed. The tested commit must be `ahead` of the commit
   that run built. Earlier runs but none qualifying (a quiet area whose intent artifact expired and
   whose intent jobs fell out of the newest 100 runs): the tested commit must be `ahead` of the
   newest 10 different commits the earlier runs built (a run at the tested commit itself declined, so
   it is skipped), so the area builds instead of being blocked forever (a decline records no intent)
   without letting an old re-run overwrite a newer deploy. Several commits are compared because a
   re-run of an old Main tests run makes the newest run one for an old commit. With no such run, or
   no earlier run at all, the area builds.
3. **Paths.** The area's paths must have changed between the last deployed commit and the tested
   commit (`dorny/paths-filter` with an explicit base and ref). Backend and web use the
   `runtime-build-*` filters of `ci-path-filters.yml`; the other routes use
   [`main-deploy-path-filters.yml`](../../.github/main-deploy-path-filters.yml). Those filters list
   only what changes the deployed artifact, never test files or test workflows: every deploy starts
   with an empty edge cache, so an unnecessary Worker deploy sends crawler traffic to the origin.
   When `pnpm-lock.yaml` is the only match, `deploy-gate/area-dependencies.mts` compares the packages
   the area resolves at both commits, build tools included, and the area deploys only when they
   differ. If that comparison fails, the area deploys. `sync-articles` has no dependencies to compare.
4. **Build** at the tested SHA (`github.event.workflow_run.head_sha`, never the default branch
   tip). Backend and web never build: infra verifies each image's attestation against the tested
   commit, and only a merge group's image is signed for that commit. These two routes resolve the
   merge group's attested image for the tested SHA (`ci/resolve-published-images.sh`); backend and
   web deploy only merge-queue-attested images, and a commit without one is skipped and the run
   still ends as `success`. Merge groups publish an image when the area's `build-*` filter
   matches, so a commit that matches `runtime-build-*` has one unless that advisory publish or
   attestation failed.
5. **Intent.** `<area>-deploy-intent` (`backend`, `web`, `cloudflare-worker`, `lambdas`,
   `storybook`, `docs`, `articles`) succeeds only when this run published a deployable build, and
   first re-runs the ancestry check against the current baseline ("Re-run failed jobs" keeps the
   earlier gate outputs, so a stale retry must not record intent; it fails with an `::error::`), then
   uploads `deploy-intent-<area>` (`deploy-intent.json`, 7 days) as its last step, all through the
   [`deploy-intent` action](../../.github/actions/deploy-intent/action.yml); that artifact
   is the next run's baseline.
   [Dispatch completed deploy](../../.github/workflows/dispatch-completed-deploy.yml) sends
   `source_revision` (the deploy run's `head_sha`, which is not necessarily the built commit; infra
   deploys the `source_revision` recorded in the intent artifact), run id and attempt only when the
   run succeeded and its intent job did.

Web also seeds the `web-arm64-base-alpine` Docker layer cache in the default-branch scope
(`seed-alpine-cache` in `main-web.yml`) whenever its runtime paths changed, whether or not an
attested image exists for the commit. The job is `continue-on-error`: a failed seed never fails the
deploy run. Pull-request and merge-group builds can read that scope, so
they do not re-run the Alpine upgrade. The publish workflows (`publish-*-images.yml`) only run in
pull requests and merge groups; main never builds images.

Each route has a workflow-level concurrency group (`main-backend`, `main-web`, ...) with
`cancel-in-progress: false`. The group is at workflow level so the ancestry compare starts only
after the previous run of the route has finished and sees its result. GitHub keeps one pending run
per group, so a burst of tested commits skips the intermediate ones and deploys the newest; that is
intended. The Worker, Lambdas and Storybook artifacts expire after 7 days, so a route red for
longer needs a fresh run (any change to the area) before it can deploy.

Docs Publish and Sync Articles publish nothing from a Main tests run that did not conclude
`success`, whichever suite failed or was replaced while pending. Their own runs still end green with
the intent job skipped, so nothing turns red for the unpublished change. It ships with the next
successful Main tests run, including a re-run of the failed jobs, because the paths are compared
with the last published commit.

[Nightly](../../.github/workflows/nightly.yml) keeps what a push run does not do: the static, Cloudflare
Worker, Lambdas and tooling areas, the backend and web static checks, the credentialed suites and the
paid live-provider checks. Those need secrets or are off the critical path, so they stay out of
every push. Nightly also still runs the query-profile open-issues check, in its static run.

## Area workflows and test selection

<a id="area-test-suites"></a>Backend and Web selects eligible areas and plans tests from the
pull request layer or the current squash queue entry. Other area workflows use the combined
queued range for merge groups. Workflow and action changes select every area. See
[diff scope](reference-ci-ci-job-conditions.md#change-detection-diff-scope).

Backend Bun compatibility runs as its own job so Node declarations continue to define production
type safety, while the required backend gate also fails on Bun declaration differences so the
backend stays switchable to Bun.

Web test jobs download the built runtime that the `static-web` producer job uploaded in the same
run, and the artifact expires after 7 days. A consumer re-run after that fails on the download:
re-run the producer job (or all jobs) so it publishes the runtime again. The compiler cache is
optional and cannot block that publication: its restore is bounded and non-blocking, and its save
runs after the runtime upload.

<a id="area-workflows"></a>Patch coverage is enforced by each area's `coverage` job on pull requests only, over the layer's own
lines. `ci/coverage-area-rules.mts` builds the no-mistakes `coverage-patch` rules from the Vitest
exclusions. Each rule pools changed instrumented lines across files (`aggregate: diff`) after merging
LCOV shards. Backend requires 95%, web 80%, and web API, email templates, Cloudflare Workers,
Lambdas, shared TypeScript and portability entry points 100%. Backend scripts and Storybook are
exempt. Missing LCOV for executable changes fails even when no suite ran. Each queued entry was already gated at its pull request, and
the combined queued range would charge an entry with other entries' lines and add a job per area and
an ejection path for nothing.

For mixed coverage, `ci/filter-bun-coverage.mts` identifies Vitest records by their branch
totals (`BRF:`). It combines their executable line numbers across shards for each exact
source path (`SF:`). Two files named `get.mts` in different directories have separate lists.

When Bun store jobs publish coverage or run a manual trial, shard 1 asks V8 for untested backend files.
It appends only records with zero lines, functions and branches to an existing measured
report. This preserves the distinction between an unimported file with no executable
lines and a missing executable file. The latter still fails the patch gate.

When only Bun reports a changed backend file, the gate in #10971 asks Vitest's V8 provider
which lines are executable without running tests. For example, a type annotation can be
absent from that list while the untested return below it still counts. The gate uses Bun's
observed hits and counts a missing executable line as uncovered unless another shard hits it.
The map supplies no branch results and cannot replace a missing coverage report.

Mapping requires the requested commit checked out and a clean copy of each selected file.
Git and Vitest treat selected names such as `[id].mts` as literal paths. The gate keeps
the original Bun counts for nonregular files and files that V8 omits entirely.
An explicit V8 report with zero executable lines
is a usable map. For example, a file containing only re-exports contributes no lines
to patch coverage even when Bun reports hits for those exports.

Compare the same patch against fresh copies of the mixed and Bun-only reports with
`COVERAGE_AREA=backend COVERAGE_BASE=HEAD^ COVERAGE_HEAD=HEAD ./ci/coverage-artifacts.sh area-check`.
The command rewrites reports under `coverage-artifacts/`. Check a covered line, an
untested return and a type-only edit separately. Check the complexity result too.
The CRAP limit is 30 and uses the same reports. For [test removal](tests.md#test-suite-rules),
compare the same suite and runner before and after. Bun supplies observed line hits.
The backend map protects the denominator because [re-exports can mask an untested return](https://github.com/jongleberry/no-mistakes/issues/11632).
Bun suites do not need a second Vitest run to match V8 totals.

[`forward-clock.yml`](../../.github/workflows/forward-clock.yml) runs weekly, never on a pull request or
in the merge queue, to find test time bombs before they go off: a test that pins a fake clock to a fixed
date but compares against the real clock passes until that date and then fails every PR at once (#6934).
Fix a
finding by deriving dates from the controlled clock or using relative expiries, never by moving the
pinned date forward. PostgreSQL, Valkey, and the AWS emulator run on the shifted clock so
signature and expiry checks agree with the test process. [fake-gcs-server](../../backend/test-helpers/gcs-emulator.mts)
uses the real clock.

The backend modules job runs each project under Bun at both offsets. It reads the same
forward-clock exclusions as the Vitest unit shards and runs all projects even after a failure.
Each modules artifact contains a JUnit file per project so the report can identify missing
results and distinguish tests with the same name. The statement budget job runs the same serial Bun batch as regular CI
at both offsets. It combines per-file JUnit reports into one artifact per offset. Web API runs once
under Bun at each offset with its own shifted PostgreSQL and Valkey instances. This adds two
jobs and keeps the serial API suite separate from the remaining Vitest unit shards.

Unit shards analyze the restored baseline and use an eager autoanalyze cadence because tests rapidly
grow tables that started empty. Autoanalyze refreshes ordinary tables and partition leaves, not
partition-parent inheritance statistics; the initial whole-database analysis remains necessary.
The live schema checks run before the dump so they see the migration output. PostgreSQL can
re-parenthesize equivalent expressions during restoration.

`actions/download-artifact` v8.0.2 logs success and then stays alive until the step deadline
(#4328, #5453), so no workflow uses it. If a
backend-unit shard's prepared database download fails, inspect that step's error before investigating missing
coverage: database restore, backend setup, and tests have not started, so missing coverage is a
downstream consequence.
