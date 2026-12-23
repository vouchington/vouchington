# Dependency Updates

Two bots keep this repo's dependencies fresh:

- **Dependabot** — owns configured Vouchington package managers (npm, Docker, GitHub Actions). Config: [`.github/dependabot.yml`](../../.github/dependabot.yml).
- **Renovate** (Mend-hosted GitHub App) — owns the residual gaps Dependabot has no native manager for: the Node version in `.nvmrc`, plus version literals embedded in workflow YAML and shell scripts via regex `customManagers`. Config: [`renovate.json`](../../renovate.json).

## Dockerfile base images

The daily mirror publishes only the reviewed digests in [the inventory](../../ci/dependency-mirror/images.json).
A moved upstream tag produces a warning until an inventory update passes review.
After publication, Renovate checks both Dockerfiles and the macOS AWS emulator helper
against GHCR on every run. Its
`CI dependency consumer digests` group updates Node and Distroless digests in one PR
while keeping each stage's tag. Dependabot skips those images. Review the image builds
and Trivy results before merging.

## Review and merge

The supervisor session merges dependency-bot PRs after a code-reviewer review and a passing policy
check. The Dependabot auto-merge workflow was removed, and Renovate sets `automerge: false`; neither
bot arms GitHub auto-merge. This does not change the CI trust boundary: queueing a same-repository
dependency-bot PR still causes a merge-group run with the existing CI credential policy, so the
review comes before the PR enters the merge queue.

Dependabot waits seven days after a release (`cooldown`), except for first-party packages. pnpm's
`minimumReleaseAge` is 10080 minutes (seven days) with the same first-party exclusions, so both gates
match. List first-party exclusions by exact package name, not globs: the `pnpm-release-age-policy`
rule rejects a glob that is not in its registry.

Renovate applies the same gate: a global `minimumReleaseAge` of `7 days` with
`internalChecksFilter: "strict"`, so a version younger than seven days is skipped instead of opening
a pending PR. Packages published by this repository (the `ghcr.io/vouchington/dependency-*` images)
set `minimumReleaseAge: null` and wait zero days. The third-party images tracked in
`ci/dependency-mirror/images.json` get the 7 day gate.
Third-party tools that float on their own (for example `PNPM_VERSION=12` in the Dockerfiles and the
`.nvmrc` major) have no gate of their own; see the PR that introduced this policy for the list.

`engines.node` is a floor, not the runtime pin. Dependabot's hosted updater runs the active Node LTS
and cannot be configured, and `engineStrict` makes every pnpm call there fail when the floor is above
that version, which stops all npm version and security updates. Keep the floor at or below
Dependabot's Node major; `.nvmrc` and the runtime images select the Node version actually used.

pnpm itself is not pinned. The root `package.json` has no `packageManager` field, so local installs
run whichever pnpm is installed. CI uses the released shared tooling action to resolve an aged stable pnpm release and
download its native binary, avoiding a temporary npm project and its `npm ci` bootstrap. Jobs
with specialized install ownership use the shared resolver with the native installer; the shared
setup action owns ordinary workspace installs. Docker builds
continue to run `npm install -g pnpm@<major>` independently. Moving to the next major is a manual
edit. An enforced package-manager pin would make pnpm write `pnpm-lock.yaml` as two YAML documents,
which single-document lockfile readers and GitHub's dependency graph
(dependabot/dependabot-core#15904) do not fully read.

<a id="no-mistakes-releases"></a>A `no-mistakes` release can change the format of its PostgreSQL
catalog. CI generates the catalog from the migrated database using the locked `no-mistakes`
version. Backend analysis downloads that run's catalog. Static analysis runs without a database
and skips catalog-backed rules.

Locally, point `DATABASE_URL` (in the environment or in `.env`) at a freshly migrated development
database and run `pnpm run no-mistakes`. This regenerates the gitignored catalog before running
the rules. If generation fails, the command still runs static checks and exits nonzero.
Pre-push generates it and runs the catalog-backed rules when that connection is
configured. With no database URL, both entry points report that they skipped those rules.
The pre-push catalog check is advisory because the local schema can differ from the branch.
Only CI's `no-mistakes-postgres` job enforces these rules before merge against a freshly
migrated database.

Dependabot groups only verified package families and release trains; catch-all version and security
groups are forbidden so each PR stays reviewable. Security updates are eligible immediately. Major
updates still require manual review. First-party GitHub Actions release trains are grouped one PR per
source repository, because a reusable workflow and a composite action from the same tagged release
otherwise surface as separate dependencies. See `.github/dependabot.yml` for the sources.

Native dependency policy and automation are owned by the
[client repository](https://github.com/vouchington/vouchington-clients).

## References

- <a id="frozen-install-policy"></a>[Frozen-install policy](reference-dependency-updates-frozen-install-policy.md)
- <a id="optional-peer-instance-keys"></a>[Optional peer instance keys](reference-dependency-updates-frozen-install-policy.md#optional-peer-instance-keys)
- [Docs pinning policy](#docs-pinning-policy)
- <a id="manually-maintained-pins"></a>[Manually maintained pins](reference-dependency-updates-manually-maintained-pins.md)
- <a id="adding-a-new-pinned-binary"></a>[Adding a new pinned binary](reference-dependency-updates-adding-a-new-pinned-binary.md)
- <a id="supply-chain-policy"></a>[Supply-chain policy](reference-dependency-updates-supply-chain-policy.md)

### <a id="docs-pinning-policy"></a>Docs pinning policy

Exact pins belong in package-manager, lock, or toolchain files that Dependabot, Renovate, or a
frozen install can update:

- `pnpm-lock.yaml`, which records what actually installs
- `.mise.toml` (Renovate)
- GitHub Actions 40-hex SHAs with a version comment

`package.json` specifiers are not exact pins. `pnpm run syncpack:lint` ([config](../../.syncpackrc.json))
requires every external dependency, including first-party `@vouchington/*` packages, to use a caret
(`^`) range and one version across all workspaces. The lockfile, not the specifier, fixes the
installed version. Dependabot keeps each specifier's existing prefix, so its bumps stay caret
ranges, and no repository workflow writes exact specifiers. Run `pnpm run syncpack:fix` after
adding or editing a dependency. An exception needs its own labelled `.syncpackrc.json` version
group that states the reason.

Living docs name majors or minimums, or point at those owner files. Do not copy a current `x.y.z`,
commit SHA, or image digest into markdown. A bot PR must not need a docs path to stay accurate.

`repo-file-policy` (`living-docs-pin-guard.mts`) enforces this on the pages this policy cleaned,
including docs-only PRs. Do not keep that check only in `test-tooling` Vitest, and do not add those
READMEs to `TEST_FIXTURE_DOCS` just to run the assertion — that would skip the docs-only path and
expand ordinary docs PRs into full CI. A single page never qualifies for `TEST_FIXTURE_DOCS` merely
to reach a static guard; a whole tree qualifies only when every markdown file in it is read by a
Vitest test at runtime (see `docs/prompts/**` and `.agents/skills/**` in
[`ci-fixture-doc-classifier.test.mts`](../../.github/workflows/ci-fixture-doc-classifier.test.mts)).

Coverlet configuration for native clients lives in the
[client repository](https://github.com/vouchington/vouchington-clients).

Exact versions in docs are allowed only when they are historical facts that will not be restamped:
compatibility holds, incident records, and minimum SHAs. Dual executable pins
that both run (lychee, gitleaks and Bun in `.mise.toml` and workflow YAML) stay exact in those files and
are kept in lockstep by no-mistakes `version-pin-consistency`.
