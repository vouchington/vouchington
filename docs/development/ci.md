# CI Reference

Why CI is shaped the way it is. Workflow YAML is the source of truth for triggers, jobs, and
dependencies; `pnpm run ci:topology --format mermaid` renders the exact graph. For local commands see
[tests.md](tests.md), and for the rest of the CI docs see the [CI documentation index](ci/README.md).

## Budgets and cost

CI is expensive, including GitHub Actions artifact and cache storage, so every artifact and the
repository retention setting are as short as possible. The scheduled
[cleanup-artifacts.yml](../../.github/workflows/cleanup-artifacts.yml) sweep deletes only
delete-classified artifacts from runs that concluded `success` or `cancelled`: failed runs keep
their same-run handoffs because a rerun may need them. Which names are kept or deleted is defined
once in [ci/cleanup-artifacts-patterns.json](../../ci/cleanup-artifacts-patterns.json).

Merge-group GHCR publication and provenance attestation are advisory: a registry outage must not
eject unrelated queued PRs, so those steps warn instead of failing the group. Everything that
validates the image (build, smoke, Trivy) still gates. The cost moves to main, where the resolver
treats an image that is absent or lacks verifiable provenance as missing and rebuilds and attests it
before the `Main CI` success that releases deploys. A pushed but unattested image is never reused.

## Principles

- Toolchains downloaded from GitHub Releases at job start (Node via `actions/setup-node`, gitleaks,
  mise tools) fail whole jobs when Releases is slow, and a merge-group failure ejects an unrelated
  entry. A job that runs only dependency-free scripts on `ubuntu-slim` uses the image's built-in Node
  (above `engines`) and has no `setup-node` step; keep it that way.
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

Four sentinel jobs, `backend-deploy-gate`, `web-deploy-gate`, `cloudflare-worker-deploy-gate` and
`lambdas-deploy-gate`, each `needs` exactly one area's suites (backend: modules, unit, postgres-schema,
smoke, explain-analyze; web: vitest, api, integration, Playwright; the Worker and Lambdas suites
run here too). A sentinel succeeds only when every suite of its area passed and is skipped when one
failed or was replaced while pending. Storybook gates nothing. A red suite therefore blocks only
its own area's staging deploy.

## Staging deploys wait for the area's tests

[`dispatch-staging-deploy.yml`](../../.github/workflows/dispatch-staging-deploy.yml) sends the
backend, web, Cloudflare Worker and Lambdas deploys to vouchington-infra once the area's suites
passed on main (#7548). Infra deploys exactly the publish run it is sent and checks that run's own
head commit, so the payload names the publish run, never the tested commit. Whichever of "tests
passed on S" and "publish run finished" comes last triggers it, and it decides from the current
state, so event order and a replaced pending suite run lose nothing
([`ci/staging-deploy-gate/decide.mts`](../../ci/staging-deploy-gate/decide.mts)):

1. S is the newest Main tests run whose area sentinel succeeded.
2. The run to deploy is the newest publish run (`main-<area>.yml`) at or before S, by ancestry. A
   successful backend or web run with no `*-deploy-intent` job changed no deployable input and is
   stepped past. If the run is still running, failed or cancelled, nothing is sent and no older run
   is used: the area waits for its publish to be green.
3. A commit status `staging-deploy/<area>` on the published commit records the run and attempt that
   was sent, written after the dispatch succeeds, so a later event does not send it again. Delivery
   is at least once: a failed status write or two simultaneous events repeat a dispatch, which
   infra treats as a redeploy of the same artifact (the manual redeploy path is the same).

A burst therefore deploys the newest passing state rather than every commit, and an area whose
suites stay red keeps its last deployed revision. The Worker and Lambdas artifacts expire after 7
days, so an area red for longer needs a fresh publish run (any change to the area) before it can
deploy. The docs, Storybook and article routes still dispatch from
`dispatch-completed-deploy.yml`.

[Nightly](../../.github/workflows/nightly.yml) keeps what a push run does not do: the static, Cloudflare
Worker, Lambdas and tooling areas, the backend and web static checks, the credentialed suites and the
paid live-provider checks. Those need secrets or are off the critical path, so they stay out of
every push. Nightly also still runs the query-profile open-issues check, in its static run.

## Area workflows and test selection

<a id="area-test-suites"></a>CI never selects individual test files. File-level selection was removed,
and bringing it back for pull requests was replayed against recent pull requests and deferred: it
needs a patch-coverage design for partial test runs and out-of-sample evidence for its safety rules,
because each missed test costs a merge-group ejection. Each selected area runs its full owning
Vitest projects or Playwright specs. A workflow or action change selects every area, docs-only pull
requests skip selected areas, and a merge group selects the areas its combined queued range touches.
A pull request selects from its own layer's files; the two scopes differ on purpose
([diff scope](reference-ci-ci-job-conditions.md#change-detection-diff-scope)).

Backend Bun compatibility runs as its own job so Node declarations continue to define production
type safety, while the required backend gate also fails on Bun declaration differences so the
backend stays switchable to Bun.

<a id="area-workflows"></a>Patch coverage is enforced by each area's `coverage` job on pull requests only, over the layer's own
lines (rules in `.coverage-rules.yml`). Each queued entry was already gated at its pull request, and
the combined queued range would charge an entry with other entries' lines and add a job per area and
an ejection path for nothing.

[`forward-clock.yml`](../../.github/workflows/forward-clock.yml) runs weekly, never on a pull request or
in the merge queue, to find test time bombs before they go off: a test that pins a fake clock to a fixed
date but compares against the real clock passes until that date and then fails every PR at once (#6934).
Fix a
finding by deriving dates from the controlled clock or using relative expiries, never by moving the
pinned date forward. Every server the suites call runs on the shifted clock too (PostgreSQL, Valkey,
and the AWS emulator through `aws-emulator-forward-clock.mts`): an unshifted server rejects the
process's signatures or disagrees about expiry, which is a harness failure, not a time bomb.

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
