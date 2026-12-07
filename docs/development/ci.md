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
