# CI Reference

Why CI is shaped the way it is. Workflow YAML is the source of truth for triggers, jobs, and
dependencies; `pnpm run ci:topology --format mermaid` renders the exact graph. For local commands see
[tests.md](tests.md), and for the rest of the CI docs see the [CI documentation index](ci/README.md).

## Budgets and cost

Every CI job targets a runtime budget via fewer, longer-running shards; the ceiling is a
performance budget, not a timeout or CI failure threshold. The scheduled
[`ci-job-runtime.md`](../prompts/scheduled/ci-job-runtime.md) prompt turns the highest-ranked breach
of the ceiling into one issue, and the scheduled
[`ci-log-quality.md`](../prompts/scheduled/ci-log-quality.md) prompt selects one bounded,
diagnostics-preserving log fix. Use the
`ratchet-github:review-ci-logs` skill to separate real failures
from source echo, cascades, and volume-only output.

CI is expensive, including GitHub Actions artifact and cache storage, so every artifact and the
repository retention setting are as short as possible. The scheduled
[cleanup-artifacts.yml](../../.github/workflows/cleanup-artifacts.yml) sweep deletes only
delete-classified artifacts from runs that concluded `success` or `cancelled`: failed runs keep
their same-run handoffs because a rerun may need them. Which names are kept or deleted is defined
once in [ci/cleanup-artifacts-patterns.json](../../ci/cleanup-artifacts-patterns.json). See
[Artifact Rerun Safety](ci/workflows/reference-artifact-rerun-safety.md). The weekly
[GHCR cleanup](../../.github/workflows/ghcr-cleanup.yml) keeps images main still reaches and deletes
images from ejected or failed merge groups after a seven day grace period.

Merge-group GHCR publication and provenance attestation are advisory: a registry outage must not
eject unrelated queued PRs, so those steps warn instead of failing the group. Everything that
validates the image (build, smoke, Trivy) still gates. The cost moves to main, where the resolver
treats an image that is absent or lacks verifiable provenance as missing and rebuilds and attests it
before the `Main CI` success that releases deploys. A pushed but unattested image is never reused.

Log volume is a cost too, so noise with no reader is suppressed at the source: Valkey runs as a step
container (a service container dumps its full `docker logs` at teardown on every run), pnpm installs
use `--loglevel=warn`, Docker build steps disable buildx provenance metadata, Trivy tables go to
artifacts with only nonzero findings printed, Storybook's repeated bundler warning prints once,
backend query-profile lines reach only the hit collector's file unless diagnostics are on, and
failure-only Valkey logs drop the search module's per-field startup warnings.
Each is enforced by a workflow test, so do not undo one to chase a different symptom.

The tooling fork-leak preflight reaches a real backend command client through its shared setup,
even though its generated job uses an in-memory queue. Its workflow therefore needs an
owned disposable Valkey service; passing the generated test assertions alone does not establish
that the process completed without unhandled connection errors.

## Principles

Tests are fail-fast-ish (`--bail=3` for Vitest; `maxFailures: CI ? 3 : undefined` for Playwright). Path
filters for Playwright, web integration, and Docker image builds should skip Markdown-only,
Vitest-only, test-helper-only, and Storybook-only changes unless the workflow directly owns the
changed files.

- Hosted CI does not cache the pnpm store or `node_modules`; dependency installs use the runner's
  store directly, without a cache restore path. `actions/setup-node` package-manager caching is also
  disabled. Playwright browsers and shared web test runtime output may use SHA-pinned
  `actions/cache` under the [GitHub Actions checklist](../checklists/github-actions.md).
- Toolchains downloaded from GitHub Releases at job start (Node via `actions/setup-node`, gitleaks,
  mise tools) fail whole jobs when Releases is slow, and a merge-group failure ejects an unrelated
  entry. A job that runs only dependency-free scripts on `ubuntu-slim` uses the image's built-in Node
  (above `engines`) and has no `setup-node` step; keep it that way.
- A CI download is attempted at most twice, with a short timeout on each attempt. A timeout or
  connection failure is retried; an HTTP 4xx other than 408 or 429 is not. A checksum or digest
  mismatch deletes the downloaded (or tool-cached) bytes and fetches once more; a second mismatch
  fails the step naming the expected digest and both actuals (#6992). `ci/curl-to.sh` implements
  this (`CI_DOWNLOAD_EXPECTED_SHA256`) for the artifact download action, the Trivy installers and the
  regctl installer; `ci/mise-install-with-retry.sh` applies it to `mise install`, and
  `ensureAwsEmulatorBinary` in `@vouchington/aws` applies the attempt limit and stall timeout to the
  backend tests' AWS Emulator package (`backend/test-helpers/aws-emulator.mts` sets two attempts);
  there a digest mismatch fails at once instead of refetching. Verification itself
  is never weakened to make a retry pass: an empty or malformed expected digest refuses the download.
  In GitHub Actions `ci/mise-install-with-retry.sh` fails at once when neither `MISE_GITHUB_TOKEN`
  nor `GITHUB_TOKEN` is set, so a step must set `MISE_GITHUB_TOKEN: ${{ github.token }}` (#7004).
- `lingua-rs` downloads a native binary from GitHub releases in its postinstall, which made installs
  slow and flaky. Jobs that never load language detection skip that download; every job that runs
  backend code keeps the binary, cached by [setup-backend](../../.github/actions/setup-backend/action.yml)
  so the postinstall needs no network. A job that newly imports `lingua-rs` must not skip it. The
  Docker image build installs inside the Dockerfile and stays uncached.
- Cache keys that use `hashFiles` must target source files and manifests, not broad directories, so
  dependency trees are never traversed while keys are evaluated.
- Web-stack test jobs clear Next.js runtime output and Wrangler/Miniflare state before tests,
  because stale caches have caused false failures. Only explicit performance caches may be
  restored, and their keys must invalidate often.
- Local development and reused agent worktrees keep binaries and `node_modules`
  across runs, so setup assumes a dirty workspace and reconciles it; GitHub-hosted runners start
  clean every job and have nothing to reconcile.
- Tracked repository hook payloads exit immediately when `GITHUB_ACTIONS=true`: explicit workflow
  setup actions are the sole owners of CI dependency setup.
- Git hooks (`.husky/`): there is no pre-commit hook. `post-rewrite` is the single install point
  after a rebase, and `post-checkout` installs only for branch checkouts (`$3=1`) outside a rebase.
  `pre-push` runs `dev/run-impacted-checks.mts`: type-aware oxlint and `oxfmt --check` on files
  changed against the merge base with `origin/main`, nothing else; whole-repository scans, test
  suites and anything needing a database or `.env` stay in CI. Exit 1 blocks the push; exit 2
  (the runner could not run) only warns.
- Checkout-only aggregate and result gates must not spend their bounded budget reconciling
  dependencies after a branch switch.
- Image workflows build validation-local images with no remote layer cache (backend, native and web),
  so they stay cheap and reproducible. Every measured variant (GHA cache, registry cache at mode=max
  and mode=min, a cached `deps` stage) cost more merge-group time than it saved pull requests; the
  measurements are in #7298. The one exception is the web image's Alpine upgrade layer: a main
  push writes it to its own GHA scope and builds only read it, so an Alpine CDN outage cannot
  eject a merge-queue batch. Private infrastructure owns production image publication.
- Optional trusted web image publication takes `SENTRY_AUTH_TOKEN` when present; without it the
  validated image still publishes without source maps, and pull-request and Nightly runs never
  receive the token. A successful deploy dispatch is not deployment evidence; operators verify the
  matching private receiver run
  ([deployment CI/CD flow](../overview/infrastructure/reference-deployment-ci-cd-flow.md#operations-and-failure-handling)).
- GitHub-hosted runners are ephemeral and single-job-per-VM, so workflows use no shared-host locks
  or host-pressure diagnostics. Test listeners allocate ephemeral ports in-job, which is
  coordination within one job, not cross-job scheduling.
- The `static-web` check produces one production-profile web build, cached under an exact run,
  attempt, and commit key, for the web integration and Playwright jobs in the same run. Consumers
  validate the manifest and rebuild locally when the cache is missing.
- AST-grep scans honor each rule's declared severity: errors block CI and warnings report staged
  cleanup work, so entrypoints must not use a bare `--error`.

## Area workflows and test selection

<a id="area-test-suites"></a>CI never selects individual test files. File-level selection was removed,
and bringing it back for pull requests was replayed against recent pull requests and deferred: it
needs a patch-coverage design for partial test runs and out-of-sample evidence for its safety rules,
because each missed test costs a merge-group ejection. Each selected area runs its full owning
Vitest projects or Playwright specs. A workflow or action change selects every area, docs-only pull
requests skip selected areas, and a merge group selects the areas its combined queued range touches.
A pull request selects from its own layer's files; the two scopes differ on purpose
([diff scope](reference-ci-ci-job-conditions.md#change-detection-diff-scope)). Only the nightly
schedule and manual dispatch select every area without a diff. Static-analysis failures suppress
only the tests and Docker validation builds they gate. Backend static runs in parallel with the
backend tests and typecheck, which start from `changes`; only the image jobs wait for it, and the
`backend` gate still requires it. Main push workflows stay independent with
`cancel-in-progress: false`.

<a id="test-plan-shadow"></a>**Shadow test planning is live and changes nothing about what runs.**
[`test-plan-shadow.yml`](../../.github/workflows/test-plan-shadow.yml) starts when a Backend, Web,
Cloudflare Worker, Lambdas or Tooling run for a same-repository pull request finishes. It is a
non-required job on `ubuntu-slim` that cannot fail the pull request. It stops early when the run
uploaded no JUnit reports, as when path filters skipped the area. As a `workflow_run` workflow it
runs from the default branch, so a change to it takes effect only after it merges.

- **Plan.** It runs `no-mistakes tests plan` for Vitest and Playwright with the `pullRequest`
  environment of [`.no-mistakes/testPlan`](../../.no-mistakes/testPlan/default.yml), over the pull
  request's own diff. The plan holds two safety rules: any backend source change also selects
  `backend-contract-artifacts`, and `backend/data-stores/psql/**` also selects the generated-columns
  freshness test; `backend/api/**` selects every Playwright spec.
- **Measurement.** It compares the plan with the run's own JUnit reports and writes a step summary,
  one `test-plan-shadow` log line and a 7-day `test-plan-shadow-<run id>` artifact. They hold the
  planned and total test files, the estimated job-minutes saved (the summed JUnit durations of
  unplanned files), and the misses: files that failed in the full run but were not planned.
- **Bar.** Zero misses over about 200 pull requests, then a separate decision to apply planning on
  pull requests only. Merge groups keep every suite either way, because each missed test costs a
  merge-group ejection.
- **Limit.** A miss shows only when a pull request actually breaks a test the plan skipped, so
  planner blind spots on passing pull requests stay invisible. Finding them needs per-test-file
  coverage from the full suites and `no-mistakes tests audit`, which our suites do not produce.

<a id="area-workflows"></a>The per-area workflows run on pull-request
events and merge groups, and their names are the Main ruleset's required gates (see
[.github/workflows/AGENTS.md](../../.github/workflows/AGENTS.md)). `static` runs full static
analysis on every change, docs-only included, as three parallel jobs in
`static-code-analysis.yml`: `static-types` (email-template build, the `tsc --noEmit` steps and
type-aware Oxlint, which need no mise tools), `static-code-analysis` (the policy, lint and format
checks, with mise tools) and `no-mistakes`. The `static` gate requires the whole reusable
workflow, so a failure in any of them fails it. Every other area starts with a `changes` job that
selects it from shared path filters, and the job named after the area is the required check and
passes when the area is skipped. Credentialed suites skip on untrusted pull requests, and
Storybook skips on them unless a dependency bot opened the PR. Backend native image validation
stays credential-free so dependency bots can verify the shipped binary and native-library pairing
without receiving cloud credentials. Cloud boot checks retain their separate trust boundary.

Backend Bun compatibility runs as its own job so Node declarations continue to define production
type safety, while the required backend gate also fails on Bun declaration differences so the
backend stays switchable to Bun.

Native Node coverage and Vitest coverage use the same AST statement representation before their
LCOV artifacts are merged. Physical-line coverage can otherwise count braces, signatures, and
multiline expressions as uncovered even when the owning behavior ran. The published coverage
converter owns that normalization; workflows preserve each native producer's capture and source scope.

Patch coverage is enforced by each area's `coverage` job on pull requests only, over the layer's own
lines (rules in `.coverage-rules.yml`). Each queued entry was already gated at its pull request, and
the combined queued range would charge an entry with other entries' lines and add a job per area and
an ejection path for nothing. Merge groups skip Vitest and Storybook coverage and every LCOV upload: each area passes
`publish_coverage: ${{ github.event_name != 'merge_group' }}` to its suites, so they run without
`VITEST_COVERAGE_ENABLED` and upload no LCOV, and the `codecov` job skips. The EXPLAIN seed and
shards and the PostgreSQL schema materialized-view check still capture native V8 coverage
(`NODE_V8_COVERAGE`) in a merge group, because those workflows do not read `publish_coverage` for
the capture. The required gates already
accept the skipped `coverage` job. Pull requests, nightly and dispatch runs upload full LCOV, and the
informational `codecov` job sends it under a carryforward flag without gating. Each concurrency group starts with a
literal area prefix and cancels only superseded pull-request runs, and
[`nightly.yml`](../../.github/workflows/nightly.yml) calls every area daily.

[`forward-clock.yml`](../../.github/workflows/forward-clock.yml) runs weekly, never on a pull request or
in the merge queue, to find test time bombs before they go off: a test that pins a fake clock to a fixed
date but compares against the real clock passes until that date and then fails every PR at once (#6934).
It runs the web-api, backend-modules and backend-unit suites with the test process clock (libfaketime),
the PostgreSQL clock and the Valkey clock (libfaketime inside each server container) shifted 60 and
90 days ahead, so a fixed expiry, a TTL or a token compared with `now()` fails in the run. A few test
files talk to a peer that keeps real time, such as the AWS emulator or a real HTTPS host, and cannot run
on a shifted clock; they are listed in `CLOCK_INCOMPATIBLE_TEST_GLOBS` in `ci/forward-clock.mts`. A
failure opens or updates one tracking issue listing the failing tests, and a clean run closes it. Fix a
finding by deriving dates from the controlled clock or using relative expiries, never by moving the
pinned date forward.

Repository policy ratchets need the comparison commit's tree even in a shallow checkout. Pull
requests and merge groups use the event base, while manual and scheduled runs compare the previous
commit. An unavailable base blocks validation; it must not silently substitute the current tree.
Local checks use `origin/main`, or an explicit `BASE_SHA` for a synthetic or alternate comparison.

Checkouts are shallow. `fetch-depth: 0` fetches every branch and tag, so the cost grows with the
repository's branch count and a slow fetch times out the 2 minute step before any test runs. A job
that needs a base takes it with `fetch-base-ref` or a depth of 2, never a full-history checkout. The
only exception is the weekly GHCR cleanup, which classifies images by reachability from main's whole
history. `checkout-depth.test.mts` enforces this.

A checkout that stalls on the runner network is retried once: the first `actions/checkout` step has
`timeout-minutes: 1` and `continue-on-error: true`, and an identical step runs only if it did not
succeed, so the stall stays visible in the first step's log and the two attempts spend at most two minutes.
`checkout-depth.test.mts` enforces the pair.

The Backend area prepares one migrated PostgreSQL baseline per workflow run for every backend database
consumer: unit shards, trusted provider tests, schema contracts, smoke tests, and EXPLAIN scenarios.
The producer checks SQL safety, staging RSS and retained-relation bootstrap, and the canonical schema
snapshot, then uploads a
short-lived custom-format dump. Each consumer restores that artifact into its isolated PostgreSQL
service before running its checks. Standalone suite dispatches prepare the same baseline themselves.
Unit shards analyze the restored baseline and use an eager autoanalyze cadence because tests rapidly
grow tables that started empty. Autoanalyze refreshes ordinary tables and partition leaves, not
partition-parent inheritance statistics; the initial whole-database analysis remains necessary.
Refresh is asynchronous and does not promise freshness before every query. Other consumers retain
their own database settings. Dedicated native migration-control scenarios still execute migrations as the behavior under test.
Snapshot validation runs on fresh migration output because PostgreSQL can re-parenthesize equivalent
conditions during dump/restore.

Pull requests and merge groups run EXPLAIN when the Backend area is selected and the shared path
filter finds an EXPLAIN input change. Inputs include backend code, shared packages, lockfiles,
workflow files, and `seed/*-topics.csv`. Markdown-only changes skip the EXPLAIN seed and shards.
The `explain-analyze-gates` job merges the captures, enforces the plan gates, and feeds the
required `backend` result on one runner. An intentional skip reports success without database
setup. Nightly and manual dispatch run the full EXPLAIN suite.

On pull requests only, the seed job also reports which EXPLAIN shards impact analysis
(`no-mistakes dependents`) would select, and `explain-shard-selection-shadow-report` lists any
would-skip shard that failed. This is shadow mode (#7295): every shard still runs and no result
depends on it. Changes to seed inputs, the harness and plan gates, workflows, actions, lockfiles,
PostgreSQL paths, or non-code files select every shard, because imports do not reach them.

`actions/download-artifact` v8.0.2 logs success and then stays alive until the step deadline
(#4328, #5453), so no workflow uses it. `./.github/actions/download-artifact` lists the run's
artifacts over the REST API, downloads each with a finite curl deadline, verifies the SHA-256 digest
GitHub recorded at upload (a missing or mismatched digest fails), extracts it, and exits. It has no
forced exit; the run's listing can lag just-uploaded artifacts (#5673), so a caller that knows the
set passes `expected-names` and the step re-reads the listing until each appears or fails naming the
missing ones; the workflow safety policy rejects the upstream action everywhere except the non-gating Codecov upload job, which holds OIDC and runs no repository action code. If a backend-unit
shard's prepared database download fails, inspect that step's error before investigating missing
coverage: database restore, backend setup, and tests have not started, so missing coverage is a
downstream consequence.

<a id="live-provider-smoke-checks"></a>The Backend area's `test-backend-credentialed` job (real AWS S3 only) and the Web
area's `test-playwright-credentialed` job call live providers as informational smoke checks: their
gates do not wait on them, they publish no LCOV, and `.pr-shepherdrc.yml` lists them under
`checks.ignore`. A provider failure is not by itself a regression in this repository, so it must not
eject a queue entry, and a rerun of a non-gating job gains nothing. The failed job stays red so the
check, the Nightly run, and the Nightly alert still report it. Recorded provider responses replayed
through `createProviderReplay` gate the
same request handling deterministically; see [live-provider smoke checks](tests.md#live-provider-smoke-checks)
for the conversion rules. The paid providers (OpenAI, OpenRouter, Anthropic, Lightpanda) are out of per-PR CI because they
cost money and rate-limit: `tests-backend-live-providers.yml` runs one job per provider from the
Nightly run (`backend-live-providers`, after `backend` publishes the prepared database) and from
`workflow_dispatch` with a `provider` input, never on a pull request or merge group. The credentialed jobs run live-provider tests, which only prove each call
works; the model-quality evals spend a call per fixture, so `evals-backend.yml` runs them only on
`workflow_dispatch` and no area DAG calls it. To add such a job, see
[Adding a Trusted/Credentialed CI Job](reference-ci-adding-a-trusted-credentialed-ci-job.md).

## Automation

Repository automation no longer dispatches agent sessions from GitHub Actions. The
local agent sessions handle what the retired dispatch workflows did: ejections, `main` failures, and
`/plan` and `/fix` requests. An agent shepherds the PR it authored with pr-shepherd. Local
sessions run the [prompts](../prompts/README.md) on their own schedule. Rebase onto `main` first. Rerun failed jobs only when the
branch is current with `main`; otherwise find the root cause and fix the flake.

- **Merge queue ejection** is triaged by a local agent session, which groups recent ejections by
  root cause, fixes flaky tests in new PRs, files issues, or comments on ejected PRs, and never
  changes an ejected PR. Replaced or dequeued queue entries leave runs that nothing else cancels, so
  a cancel workflow handles them; see
  [merge queue run cancellation](ci/workflows/reference-merge-queue-run-cancellation.md) for why
  `concurrency:` cannot. On a merge group, a failing gate-feeding suite job cancels its own run and
  the gate fails on it, so an entry ejects without waiting for the slowest suite while pull requests
  still run every suite to the end; see
  [merge queue fail fast](ci/workflows/reference-merge-queue-fail-fast.md).
- **Plan completion** ([`plan-completion.yml`](../../.github/workflows/plan-completion.yml)) is an
  advisory snapshot after every `main` push. It updates only its own marker comment and never edits
  a PR body or closes a Plan, so a clear marker means only that no warning was found, and
  planned-but-unopened work still needs a human audit.
- **PR shepherding** configures bot-comment classifiers through
  [`.pr-shepherdrc.yml`](../../.pr-shepherdrc.yml). Vendor notice formats decide suppression, never an
  author's identity alone, and Codecov comments can arrive before coverage uploads finish, so
  coverage checks determine actionable failures. General notice rules belong in pr-shepherd rather
  than repository-local classifiers.

## CI operations references

- <a id="destructive-manual-workflows"></a>[Destructive Manual Workflows](reference-ci-destructive-manual-workflows.md)
- <a id="ci-job-conditions"></a>[CI Job Conditions](reference-ci-ci-job-conditions.md)
- <a id="adding-a-trustedcredentialed-ci-job"></a>[Adding a Trusted/Credentialed CI Job](reference-ci-adding-a-trusted-credentialed-ci-job.md)
