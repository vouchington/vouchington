# EXPLAIN ANALYZE Framework

Before seeding, initialize a disposable worktree and run `pnpm run db:seed` for the development copyright
notice. `pnpm run explain:seed` loads the worktree `.env`, refuses the shared `voucha` database and skips
intermediate checkpoints when the role lacks `pg_checkpoint`. For browser QA, follow the
[volume setup](../../../../.agents/skills/vouchington-qa/SKILL.md#volume) to rebuild the entity cache.

On Linux, run `pnpm run explain:seed` and `pnpm run explain:run` directly. They share the
exclusive `/run/user/$UID/voucha-explain.lock` across worktrees and print a message when queued.
Drop any manual `flock` wrapper on that path. The outer wrapper would hold the file lock while the
command waits to acquire it. Child commands launched under the built-in lock inherit a marker and
reuse the holder's lock. CI bypasses the lock.

Each shard writes one versioned `capture-*.json` under `backend/scripts/explain-analyze/output/`.
The merged capture uses the same format. Pass 0 holds the first run and pass 1 the repeat.
Use `readPlanCaptureFile` from `@vouchington/explain-plan` to validate and read both passes.
Plan-only probes store planner settings, total cost and scan facts without the alternative plan.
Only executed captures need permission to set `track_functions`.

For a non-main worktree using the default local login, `./dev/initialize backend` checks
this permission and the two that lock-wait tests need, and requests them if any is missing. On Linux the default cluster uses `sudo`
to connect as `postgres` over the local socket. If that fails, run this once on the
development host as the developer who runs the tests.

```bash
sudo -u postgres psql -X -d postgres -v login="$(id -un)" <<'SQL'
GRANT SET ON PARAMETER track_functions, log_lock_waits, deadlock_timeout TO :"login";
SQL
```

The grant applies across the local cluster. Capture sets `track_functions` to `all`
only within its transaction. For a custom database URL, ask the administrator of the
development cluster to grant the same permission to the capture login.

Full runs and replays of any shard or domain below need a local PostgreSQL role that owns
the seed database, has `CREATEDB`, and can connect to `template1`. Close all connections to
the seed before starting the replay. A full local run makes one disposable copy of the seed.
In CI, each shard listed below makes one copy. The runner executes the selected
[isolated fixtures](../../../../backend/scripts/explain-analyze/isolated-fixtures.mts)
in sequence on that copy, then drops it before ordinary scenarios connect to the seed.
Each fixture has its own child process but can see rows committed by earlier fixtures.
Other shards and domains make no copy.

| `EXPLAIN_SHARD`       | `EXPLAIN_DOMAIN`      | Fixtures that use copies                                                |
| --------------------- | --------------------- | ----------------------------------------------------------------------- |
| `topics-retention`    | `after-retention`     | AI usage and MCP audit retention                                        |
| `topics-retention`    | `after-notifications` | Mark all notifications read                                             |
| `feeds-search`        | `ingestion-crawl`     | Story projection and post URL capacity                                  |
| `feeds-search`        | `feeds-follows`       | Top URL ranking                                                         |
| `copyright-recovery`  | `uploads-reports`     | Crawl dispatch                                                          |
| `copyright-recovery`  | `publication-topics`  | Publication scope and notification visibility                           |
| `feeds-search`        | `search-entities`     | Crawler refresh and removal eligibility pages                           |
| `embeddings-capacity` | `capacity-audit`      | Topic merge parent, alias and compatibility/priority preflight capacity |

A small functional fixture cannot establish a selective large-table plan. Dispatch scenarios keep
realistic noise in this standalone runner while unit tests cross bounded page boundaries, so plan
regressions remain distinguishable from batching and cursor failures.
The manifest establishes representative plan evidence for named production selectors; it is not a
function-coverage inventory for every stage of a daily cleanup. Add a separate captured selector
and realistic eligible and ineligible rows when a stage has a distinct access path.

The seed phase needs headroom for hosted-runner variability and resource-sampler shutdown. When
seeding reaches its completion message at the deadline, inspect the phase timings before treating
the timeout as a query-plan failure or rerunning the job.

## How it works

- **Application-like settings.** JIT is off (it is off in application OLTP sessions, and compilation
  time otherwise dwarfs execution on heavy feed queries; `EXPLAIN_JIT_MODE=on` is the diagnostic
  comparison). `work_mem` is pinned so a local run reaches the same disk-spill verdict as CI.
- **Custom and generic plans.** Local runs and CI default to `EXPLAIN_PLAN_CACHE_MODE=compare`,
  which forces both prepared-plan modes and matches the baseline identities. Use
  `EXPLAIN_PLAN_CACHE_MODE=auto` to capture PostgreSQL's choice for a diagnostic run.
  The [slowdown gate](../../../../backend/scripts/explain-analyze/generic-plan-regressions.mts)
  requires a material increase in execution time on both capture passes so a single noisy timing
  sample or a large ratio on a tiny query does not block CI.

## Determinism

- The seed and the run are separate processes that re-derive seeded ids from a shared UTC anchor
  day (`EXPLAIN_SEED_ANCHOR_DATE`). CI picks it once in the seed job and passes it to every shard
  so a boundary between jobs cannot split ids; a red anchor check near a boundary is a real defect, not a reason to rerun.
- Ordinary seeded rows are never dated after the run. The anchor day is the latest day whose noon,
  plus the largest forward offset any seed helper adds, has already passed. Rows the database stamps
  itself (`uuidv7()` ids, `now()`) therefore sort after ordinary seeded rows; relation tables check
  `id > subject_id`, and a noon anchor on the run's own day failed that check before the latest
  seeded post timestamp had passed.
- While each scenario builds its query, `Date` is pinned to the anchor noon so time-range
  cutoffs sit at a fixed offset from seeded rows. Under the wall clock a one-week window held a
  different number of posts per hour, which flipped a plan between a seq scan and a bitmap scan.
  Fixture discovery must use the same clock: an initial lookup under wall time can age a fixture
  out of its visibility window before capture begins.
- Expiring fixtures whose selectors use a bounded business window also derive their expiry and
  cutoff from that anchor. A seed restored for a later runner must retain the same eligible page;
  otherwise elapsed wall time can move every seeded row below the selector's lower bound.
- Fixtures selected with PostgreSQL's wall clock refresh only their known active rows immediately
  before capture after an archived seed is restored. A pinned application clock cannot keep an
  expired SQL-clock row eligible.
- After bulk seeding, the seed runs `VACUUM (ANALYZE)` on declared seeded relations before the first
  plan capture, instead of depending on autovacuum timing, and refreshes statistics after the
  first post batch because a fresh database plans the retained-identity trigger against empty-table
  statistics.
- Materialized views are refreshed after that statistics pass. Refresh replaces the heap and leaves
  column statistics empty, so each view is analyzed again before capture. Without `window_name`
  statistics, equality uses default selectivity and the trending ranking index is planned as a
  small bitmap that reads the whole window.
- A latest-per-entity lookup (`WHERE fk = $1 ORDER BY id DESC LIMIT 1`) needs target entities that
  are a minority of their column, with many one-row entities beside them. With only a few
  entities the planner expects each filter hit within a few primary-key rows and its cost is close
  to the foreign-key index's, so the plan can flip to a backward primary-key walk that filters
  thousands of rows. Real tables are never that skewed, and the plan then flips by margins of
  50x rather than 1.5x.
- Bounded-claim fixtures need a ready backlog large enough to distinguish an ordered index page
  from scanning all eligible work. A small eligible queue can legitimately favor a bitmap scan
  and sort even with accurate statistics; that choice does not establish unbounded backlog work.
- Approval-page plans cover both recently written and vacuumed import requests. Visibility-map
  changes affect the cost of the covering recommendation index; the selector must keep its
  recommendation-scoped access path even when heap visits are required. A global pending-request
  scan can preserve ID order while reading unrelated recommendations, so ordering alone does not
  establish bounded work.

## Gates

- The required plan verdict uses two captures on the regular seed. It flags large selective
  sequential scans and full large inputs sorted or hashed for small results, in addition to
  severe buffer overruns. A finding must appear in both captures. A selective scan passes when the
  probe avoids the scan and its total plan cost is between half and three times the chosen
  plan's total cost, inclusive. This allows ordinary planner variation while keeping expensive
  full index walks from masking sustained work. Bounded operators can also pass.
  [Scan and operator criteria](../../../../backend/scripts/explain-analyze/excessive-plan-work.mts)
- **Shared buffers per returned row.** The check measures execution-root shared hits plus reads
  per returned row. Empty results and writes without `RETURNING` use one row. Both captures must
  exceed four times the greater of 128 buffers per row or the measured bound for that capture.
  The margin accommodates changes in plan, touched pages, and output cardinality. The baseline
  records measured overages and their dominant plan operations. The analyzer reports an exact
  entry as stale, without failing, when both captures use at most 128 buffers per returned row.
  A capture near 128 can cross it between runs, so failing on staleness would eject unrelated PRs.
  Remove an entry once it is reported stale consistently. [Buffer criteria](../../../../backend/scripts/explain-analyze/buffer-gate.mts) · [Tracked overages](https://github.com/vouchington/vouchington/issues/7665)
- **Plan mode in CI baseline identities.** CI runs compare mode, so an `auto` baseline key has no
  effect there. For the buffer baseline, record only the plan modes with confirmed overages.
  Copy each exact identity from a compare-mode capture.
- Exact index and plan-shape expectations, timing, resource pressure, function-call caps, and the
  existing statistics sample baseline provide diagnostics. Scenario result and capture integrity
  checks still verify the fixture and its statements, including required evidence for function calls
  in each capture pass.
- Materialized views cannot be explained through `REFRESH`, so their scenarios explain the defining
  query from `pg_get_viewdef`.

## CI

Pull requests and merge groups use the import graph to select whole shards. The **Plan EXPLAIN
shards** job summarizes the decision. It reads the pull request's layer or the combined merge
queue range from CI change detection. Shared runtime inputs such as migrations, fixtures, and the
harness select the full suite because imports alone cannot establish which plans they affect.
Missing planner output also selects the full suite. An empty plan skips the EXPLAIN seed, and
the required gate still reports a result.

The seed job hands each shard the stopped PostgreSQL data directory, not a dump, so heaps,
statistics and settings arrive unchanged. To keep the download within what a slow runner can fetch,
the large b-tree indexes travel empty and each shard
[rebuilds them](../../../../.github/workflows/explain-analyze-deferred-indexes.sql) before its
scenarios run, then puts the seeded table statistics back. A rebuilt index keeps its OID but is
packed afresh, so it can cost less than it did on the seed server. When that alone changes which
plan a gate sees, keep the table's indexes in the archive in that script, with the reason, rather
than changing the gate.

Every push to main runs the full suite. Each shard checks that it ran its complete scenario
manifest. When adding or moving a scenario, declare its ID in the manifest owned by its runner.
Full runs also report stale baseline entries across all shards.

The [EXPLAIN ANALYZE workflow](../../../../.github/workflows/explain-analyze.yml) owns the seed-step
timeout. Shrink fixtures or batch seed work to fit it; never raise that timeout to accommodate a
larger fixture.

The `backend-data-stores` Vitest owner verifies prepared-target custom and generic plans,
transaction-local settings, and rollback of an explained write against an owned user fixture.
These mechanism checks use the existing schema. To reproduce them locally, initialize an owned
PostgreSQL worktree with a role permitted to set `track_functions`, source its `.env`, and run
`pnpm exec vitest run --project backend-data-stores backend/data-stores/psql/explain-analyze.test.mts`.
Scale-dependent scan choices belong to the EXPLAIN workload plans, where the relevant data
distribution and indexes are present.
