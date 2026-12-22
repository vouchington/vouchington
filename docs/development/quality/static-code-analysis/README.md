# Static Code Analysis

Source entrypoint: [static-code-analysis/README.md](../../../../static-code-analysis/README.md)

Rules live in code and config ([`.no-mistakes/`](../../../../.no-mistakes/), `.oxlintrc.json`, `ast-grep-rules/`, `static-code-analysis/`), not in this page. This page records where a new guard belongs, how to author and roll one out, and the reasoning behind a few rule families. Scoped repository-state invariants are in [AGENTS.md](../../../../static-code-analysis/AGENTS.md). The `config-inventory/` check generates `./dev/config-inventory` and keeps env-var, DynamicConfig, workflow-env, and package-manager gate documentation in sync with code.

Environment usage must survive refactoring between orchestration and executable workflow code; otherwise inventory cleanup can remove live configuration.

Repository workflow contracts run against the tracked checkout in the required static gate through
the [repository policy aggregate](../../../../ci/check-repository-policy-scans.mts). Their Vitest
suites exercise the same policy logic with bounded fixture snapshots. Keeping repository discovery
in the static runner prevents unrelated file changes from becoming unit-test inputs while preserving
enforcement of the committed workflow contract.

## Where To Put A New Rule (Priority Order)

Pick the highest tier that can express the rule. Keep rules small and focused (#4988).

0. **Anti-pattern or style preference?** If the rule is prescriptive style ("how we prefer to code"), do not add a check; document the convention. Only real bug, safety, drift, or foot-gun anti-patterns justify a guard.
1. **Off-the-shelf tool config.** Zero custom rule code: oxlint built-ins and plugins, `dependency-cruiser` for boundaries and cycles, `knip` for unused exports and dependencies, `tsc` strict options, `syncpack`, `squawk` for SQL, `jscpd` ([threshold](jscpd/README.md)), `oxfmt`, `selene`. The pnpm workspace graph is the source of truth for dependency edges; expose CLI-only dependencies through package scripts so Knip can trace them. Within this tier, a `tsc` compiler option outranks a lint rule. Before enabling a lint rule, check whether a higher-priority checker already covers the invariant; if it does, use that checker and keep the lint rule off.
2. **AST-grep YAML rule** for single-file syntactic patterns, kept declarative. Unconditional, product-free rules belong in the `vouchington-tooling` pack; product-specific or helper-coupled rules stay in [`ast-grep-rules/`](../../../../ast-grep-rules/).
3. **`no-mistakes` rule** for cross-file, filesystem, or app-graph invariants, and anything generic enough to apply outside this repository. Upstream-first: if the concept is not Voucha-specific, implement it upstream and configure it here instead of writing a repo-local parser.
4. **Custom Node check in `run-node-checks.mts`.** Avoid. Only for filesystem invariants `no-mistakes` cannot yet express. Keep baselines and path tables out of `.mts` rule files; when a rule accumulates baselines or control-flow special cases, reassess its tier.

## Guard Authoring Checklist

Before the first push of a new or changed guard:

- Cover the adversarial matrix: static, type-only, `require`, and dynamic imports; aliases, namespace and member aliases; spreads, rest and nested destructuring; partial mocks. Verify every AST shape that can carry the pattern (bare, template, and tagged-template strings; JSX attributes in both forms; element names; array positions; property keys and values; arrow bodies). A missed shape is the most common source of post-merge follow-ups.
- Each new branch gets a positive and a negative fixture with exact diagnostics. Guards that parse need direct parser-output tests, boundary states (empty, null, sentinel, multi-byte), and safe sentinels instead of throws on malformed input. Fixtures mirror real repository patterns, not rule-shaped toys.
- Repo-wide file guards need a fixture outside the first obvious directory, so scan-scope regressions fail locally. Use oxfmt-shaped Markdown fixtures; do not depend on hand-aligned table padding. Match export shape rather than `content.includes('symbol')`.
- Analyzer and dependency-cruiser migrations need runner-parity fixtures proving source intent and severity match every entrypoint (package scripts, per-file runners, CI) before the old guard is deleted.
- Tests that only inspect repository-root paths and import no workspace code belong under `static-code-analysis/`.
- When review catches a pattern class, add fixtures for the whole class before pushing again.

AST-grep footguns:

1. Without `stopBy: end` on a `has`/`inside`/`follows`/`precedes` clause, the matcher stops at the first child match.
2. `kind: jsx_opening_element` does not match `<Foo />`; add `jsx_self_closing_element`.
3. `sgconfig.yml` parses `.ts`/`.mts`/`.cts`/`.tsx` as `Tsx`, so one rule lists both globs and no `-tsx` companions exist. Angle-bracket assertions are invalid TSX.
4. A catch-block rule that early-returns skips sibling nodes; set a flag and check it after the block.
5. Zero hits on a new enforcement rule against the real repo is a red flag: the rule is too narrow or a `files:` glob is mis-scoped.
6. ast-grep uses Rust `regex`: no lookarounds or backreferences, and they fail silently. Consume the token and assert with `not:` or `has:` instead. For alternation, test with a multi-argument factory call, which can over-consume.
7. Rules need `isValid: false` and `isValid: true` examples whose `file:` paths match and do not match `files:`/`ignores:`; `vouchington ast-grep-examples` runs them.

## Rolling Out A Repo-Wide Guard

When a guard flags many existing files, split the rollout so reviewers can verify guard behavior before remediation lands. PR 1 introduces the guard, its CI wiring, and an externalized baseline or warn-level setting, with no broad remediation. PR 2 removes baseline entries or fixes violations in bulk. A guard that flags zero files, or a few with a straightforward fix, can land in one PR. The motivating counter-example is a complexity guard bundled with a large refactor.

Oxlint has no baseline mechanism and runs with `--deny-warnings`, so warnings fail like errors. Stage an existing Oxlint backlog as an explicit `"off"` entry that links its remediation issue, then move it straight to `"error"` when remediation lands. Do not build a repository-owned baseline for an off-the-shelf Oxlint rule. `oxlint -D plugin/rule` does not reliably override an explicit `"off"` entry, and jsPlugin rules can report a false zero until the config sets `"error"`, so verify any jsPlugin enable with a full `pnpm exec oxlint --type-aware --deny-warnings` run. An `"off"` rule is a staged or intentional policy choice, not necessarily a backlog.

### Retest the pending policies after a no-mistakes upgrade

Use the [standalone trial config](policy-trial.yml) from the repository root to reproduce
[#8898](https://github.com/vouchington/vouchington/issues/8898). It runs outside CI.

```sh
pnpm exec no-mistakes check --config docs/development/quality/static-code-analysis/policy-trial.yml \
  --only container-image-policy --only docker-build-secrets \
  --only dynamodb-access-safety --only csp-allowed-origins
```

Compare blocking diagnostics with the last measurement on the issue. The standalone config
also reports directives for unrelated rules as out of scope. Verify those against the normal
repository config before editing any directive.

For each clean rule, introduce a temporary violation in its scope and confirm the diagnostic
points to it. Remove the probe, move the rule into `.no-mistakes/rules/policies/`, and rerun
that rule with `--only` and the default config. Remove the trial file and this section when
the last rule graduates.

## Nested .oxlintrc.json

Nested Oxlint configs do not inherit ancestor `overrides` or `plugins`: they restate the root `plugins` array (including `node`), and a narrow override such as the production-only `typescript/no-explicit-any` is repeated in `web/.oxlintrc.json`. Changing a root override or plugin means checking every nested config; a fixture should assert the effective behavior in nested workspaces, not only the root.

## Enforcement Policy

Publication-reader enforcement distinguishes live eligibility checks from cached public-content
boundaries. The snapshot boundary requires the dedicated public accessor, whose fill query is
checked against canonical public eligibility. This prevents mutable entity hydration from replacing
a public snapshot without requiring database checks on cache hits.

Community membership mutations must use the shared writer so cache invalidation follows the
owning transaction's commit. The application-specific AST-grep guard rejects direct mutation SQL,
including mutations inside CTEs and appended fragments. Bootstrap seeds and test fixtures have
separate lifecycles; production membership changes cannot use those exceptions.

no-mistakes `queues` checks reject queue result waits and misleading `enqueue*AndWait` names
across backend code, including tests, through `queues.factories` in `.no-mistakes.yml`. Queue
admission may still be awaited; the forbidden operation is waiting for another job's completion
instead of durable state.

Markdown reachability and structure-budget gates run without baselines: fix violations by linking, splitting, or reorganizing, not with an exception registry. Reachability requires every included document to be discoverable from a tracked `AGENTS.md` through `README.md` indexes. A long document may contain at most one table and one Mermaid fence. Run the check with `pnpm run no-mistakes`; do not force the root `--tsconfig`, which lacks package aliases such as the web `@/*` mapping and hides reachable imports from graph checks.

Raw PostgreSQL SQL in backend tests belongs in focused first-layer helpers under the repository root `test-helpers/**` or a top-level workspace's `test-helpers/**`. Nested aliases, `test-support` directories, forwarding modules, and `test-helpers` in file basenames are rejected without a baseline, so tests consume typed setup and assertion operations rather than SQL executors.

## Dependency License Policy

`dependency-license-policy/` checks `pnpm licenses list --json` SPDX expressions for the full dependency graph, not `--prod`, which misclassifies at least one dev-only package as production. GPL, AGPL, LGPL, EPL, CDDL, SSPL, BUSL, MPL, and unlicensed or unknown packages are denied; unknown identifiers and unparseable expressions fail closed. Two copyleft entries are allowlisted narrowly in `policy.mts` because nothing from either family is vendored or shipped in a build artifact: `MPL-2.0` repo-wide and `LGPL-3.0-or-later` only for the audited `@img/sharp-*` packages. Widening an allowlist needs the same narrow scope plus reasoning.

The audit fetches the whole dependency store into a temporary directory, so pull requests and merge groups run it only when the lockfile, workspace settings, or policy change. Locked versions keep their published license, so an unchanged lockfile cannot introduce a violation; scheduled and manual runs still audit everything.

## Knip Production Exports

`pnpm run knip:production-exports` checks backend exports kept alive only by tests. Knip sets `ignoreExportsUsedInFile` at the top level, so an export that its own file also uses is not reported just because only tests import it; internal functions need not be private. A few workspaces still override it to `false` to keep reporting those exports. Workspace entries continue to model the existing external runner and framework boundaries. Backend packages with a wildcard `"./*"` manifest export also declare `"./*.test.mts": null` and `"./*/__tests__/*": null`, because Node honors the single-star key and ignores the multi-star one while nothing imports a test file by specifier. An AST-grep rule requires both keys as direct siblings of the wildcard.

Knip entries represent code invoked by a runner, framework, or browser outside ordinary imports. Private implementation files remain traversed project sources so their unused exports are visible; fixture-only imports must not make a production export appear live. The configuration keeps these boundaries explicit rather than treating every source file as an entry.

Production imports of test infrastructure make fixture implementation part of the runtime and can make test-only exports appear production-used. Dependency boundaries preserve that separation while allowing the canonical configuration needed by test runners.

Comment-based export suppression hides whether a production caller exists. Keep runtime loading in
the analysis entrypoint model so test-only helpers and unused exports remain visible during review.

## Dependency-cruiser traversal

dependency-cruiser does not read the imports of a module that `options.doNotFollow.path` matches, so
that module's outgoing imports go unchecked. Rules on imports of that module still run. The
`backend/`, `web/`, and `lambdas/` configs match build output as a `build/` directory segment, never
as a substring, so source files such as `builder.mts` stay checked. All three also skip
`node_modules`. `web/` and `backend/` skip `.next`, and `backend/` skips tests, mocks, and fixtures
outside `api-fixtures/`.

## Runtime work tunables

Numeric constants named `*BATCH_SIZE`, `*PAGE_SIZE`, `*CHUNK_SIZE`, `MAX_BATCHES`, or `*_PER_RUN` in backend runtime code must come from an owning DynamicConfig value, and direct batch or page-size `process.env` reads are rejected, so operators can tune bounded work without a deploy. External protocol ceilings need an exact allowlist entry with a reason; stale entries fail.

## Migration artifact cleanup

The relational-storage guard reads the migration-prepared PostgreSQL catalog. Every UUID array, UUID reference without a target foreign key, and scoped encoded key fails unless an exact entry in the reviewed catalog covers it. Structured documents, experiences, change history, and reviewed opaque or provider JSON stay JSON; a JSON column is not a defect. A stale catalog entry fails. See [psql AGENTS.md](../../../../backend/data-stores/psql/AGENTS.md#relational-storage).

The canonical URL terminal-root key is a generated copy of its own row's primary key, rather than a separate relationship. The guard recognizes only its exact conditional expression, the single-column `id` primary key, and the validated canonical self-reference FK; a writable key or altered target fails.

Schema test allowlists are checked against the current snapshot from their evaluated exports. This catches removed tables and columns even when an exception is composed through a spread; newly tracked allowlist modules must join the freshness check before they can pass policy.

## PostgreSQL Conflict Ordering

`postgres-conflict-ordering` and `postgres-lock-ordering` (catalog-backed `no-mistakes` rules over the generated [catalog](../../dependency-updates.md#no-mistakes-releases)) require a multi-row UPSERT's conflict target and source `ORDER BY` to begin with the same unique-index key sequence, and multi-row row locks to follow the same prefix, so concurrent writers acquire locks in one order and cannot deadlock. Dynamic SQL that reaches the parser fails closed. Tests, fixtures, migrations, views, and manual scripts are outside the production paths.

`postgres-lock-inventory` tracks detected locks across backend services. It also caps unresolved
executor SQL with one count per file, so adding a lock or raising a file's unresolved count fails CI.
The baseline keeps per-file counts, not per-line entries, so edits that only move lines still pass.
The cap is shared within a file: the reason is informational, and a decrease is not reported. After
removing a lock, run `pnpm exec no-mistakes postgres lock-inventory --write-baseline` and review the
diff. It rewrites unresolved entries per source line, so restore the per-file `unanalyzed` counts
before committing. After resolving previously opaque SQL, lower that file's count by hand, so the
leftover allowance cannot cover a new gap. Any newly detected lock requires review before its
fingerprint enters the inventory.

## PostgreSQL machinery baselines

`postgres-catalog-counts` compares the generated schema catalog with the checked-in
[object inventory](../../../../static-code-analysis/postgres-catalog-counts.json). A count increase
requires a reviewed baseline edit. A decrease fails until the baseline reflects the surviving
objects. Use the reported added and removed keys for the affected shape, and keep baseline changes
in the same PR as the schema change. [CODEOWNERS](../../../../.github/CODEOWNERS) routes changes to
both PostgreSQL inventories and their rule configuration to the owner.

A new table with both lease columns, or a table named as an outbox, needs a persistence reason in
its catalog comment. Use one of the reason tokens in the
[machinery policy](../../../../.no-mistakes/rules/postgres-machinery.yml), alongside a short
explanation of what the table must preserve.

The [SQL analysis skip inventory](../../../../.no-mistakes/rules/sql-analysis-skips.yml)
contains every rule block configured to ignore unanalyzable SQL. Static CI compares its
rule names with the [owner-reviewed baseline](../../../../static-code-analysis/sql-analysis-skips.json).
When a rule can report or advise on unresolved inputs, remove its entry from both files.
Per-rule `advise` and `report` overrides go in
[analysis-overrides.yml](../../../../.no-mistakes/rules/analysis-overrides.yml).

## Effective Vitest project timeout admission

The root Vitest config installs a `configureVitest` plugin that rejects an effective selected-project test or hook budget that is disabled, non-finite, or above the suite cap before application global setup imports. It does not cover per-test overrides or later runtime changes; source-carrier analysis (`no-mistakes/vitest-timeout-cap`) owns those, and unresolved findings stay open rather than gaining new ignores.

`ci/check-effective-vitest-timeouts.mts` runs in static CI. It boots the root config once to assert that every project resolves to a 5,000 ms test and hook budget, carries the cap plugin exactly once, is not in browser mode, and that the required test files are collected. It then boots the root config a second time with `testTimeout: 5001` and asserts the cap rejects it, which fails if the root `maxTimeoutMs` is raised. The plugin's own behavior on fixture profiles is covered by `vouchington-tooling`'s tests.

## Web route localization map

`i18n-extract/route-selector-map.mts` makes one `no-mistakes` `analyzeProject` call with a dependency report per route and global-chrome file, writes the route selector map and the catalog's `routes.json`, and fails on unresolved local specifiers and computed `import()`/`require()`. The ast-grep rules `no-computed-translation-key` and `no-message-key-cast` reject computed `t()` keys and production `as MessageKey` casts. The `workspace` relationship is load-bearing: dropping it silently expands closures and changes membership for hundreds of routes. The generator scans quoted alias-shaped literals, not `t()` calls through an AST, so finite alias registries must live in a module the route graph can reach. Its `--check` form runs in static CI; regenerate and commit both artifacts when a route, its imports, shared chrome, or a web alias changes membership. See [localization requirements](../../../requirements/users/LOCALIZATION.md).

## Live policy inputs and finite controls

The released ast-grep parity checker validates tracked local rules against the installed shared pack in required static CI. Configuration drift and copied pack rules fail before scanning application code; unit tests exercise the local rule-directory transformation with finite inputs.

Article link validation runs in required static CI through the released checker and the application’s parser, link rewriter, and raw renderer. This keeps committed-content validation out of unit-test discovery while checking the HTML the application produces. Raw rendering is separate from entity enrichment so this check does not need live data services.

The root repository-file policy command runs the released Docker image mirror and Trivy scan and
exception checks alongside the repository-specific aggregate. Static CI runs those released checks
as separate steps. The aggregate still owns workspace root catalog correspondence; finite unit
controls supply source trees instead of scanning the checkout. Shell quoting uses its existing
aggregate guard with finite YAML and shell controls. Literal Vitest project exclude arrays are
checked by the canonical ast-grep scan; resolved-project behavior remains a unit contract.
