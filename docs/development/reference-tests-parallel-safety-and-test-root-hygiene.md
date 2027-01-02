# Parallel-Safety and Test-Root Hygiene

[Back to Tests and Checks](tests.md#parallel-safety-and-test-root-hygiene)

Backend database tests run in parallel forks against one persistent, dirty database. Shared test infrastructure that is not parallel-safe shows up as "flaky" CI failures. [Suite rules R1 and R2](tests.md#test-suite-rules) forbid creating a database or changing the schema from a test.

An owner-directed partition lifecycle regression may need real child creation and retirement to prove routing and guarded deletion. Keep that exception in a later, ordered database-test phase after ordinary writers; reserve a synthetic month across processes, check that its child and aggregates are absent before claiming it, and retire only the child and rows the fixture created. CI gives each shard its own PostgreSQL service; the local worktree database remains disposable. If a failed run leaves an owned child whose cleanup cannot prove ownership, tear down and reinitialize that worktree's database before rerunning. Never clear a preexisting child or aggregate to make the reservation succeed.

## Shared rows and locks

- **Materialized-view refreshes.** Use `refreshMaterializedViewForTest` and assert only rows the test owns, because other tests may refresh in between. Fixture refreshes of non-RSS views wait on their shared test reservation before taking the statement snapshot. The same key protects the published platform-stats aggregate during API tests. The RSS crawl-tier refresh and fetch-state sync run in one transaction, and PostgreSQL serializes refreshes of that view.
- **Exact global aggregates need owned windows.** Randomized ids prevent collisions but cannot isolate an exact query over a shared aggregate. Reserve an owned window and register release with `onTestFinished`. Do not replace this with a production filter, unreserved random dates, or one global lock: those change product semantics, stay probabilistic, or serialize parallel tests.
- **Canonical URL upserts share one row.** `addUrl` returns the same `urls` row for the same normalized URL, so an absence assertion must use a URL the test just created. Do not reuse a fixed example URL or delete the shared row.
- **Jurisdiction policy approvals share one lock per jurisdiction.** Read-committed visibility means an uncommitted concealment still sees another test's committed approval. Concealment and approval inserts take the same transaction advisory lock; do not replace it with `LOCK TABLE`.
- **Catalogued shared-DB scan guard.** DB-backed projects install an observer that fails a file when a catalogued service sweep runs unscoped. Pass owned ids or a complete owned keyset cursor, and assert that an equally eligible unrelated fixture is excluded and unchanged. Timestamps, snapshots, and page sizes alone are not ownership scopes. The observer does not prove every SQL query scoped.
- **Real bounded sweeps.** Pass owned ids and a small batch size through the processor to the real sweep. Plain test-only parameters are allowed even without production callers; injected replacement sweep functions are not. Age owned rows through the relevant timestamp and keep every query bounded. Prefer timestamp changes over moving partitioned ids, and never create partitions for the fixture. Check both literal page results and continuation flags, then read an equally eligible excluded row to prove it stayed unchanged. Preserve production query plans when adding an optional ids predicate.
- **Stateful test helpers must be parallel-safe.** A module-scoped object exported from a helper is either created and torn down per test or append-only and keyed by a per-request or per-test discriminator. A shared mutable singleton with a reset endpoint lets one file wipe another's data.
- **Persistent dominant fixtures need deterministic cleanup.** A fixture that never decays out of a trending top-N (far-future UUIDv7, huge score) poisons that query for every later run. Use the self-cleaning `withDominantPostFixtures` helper so cleanup runs even on failure. This is a dataflow property, not a static rule.
- **Shared-storage overlap waits must observe in-flight state.** Counting lock requests does not prove two clients overlap; wait until the first request callback has run or the persisted owner-lease count shows both claimants.

## Private caches for statement budgets

The platform statistics and route budget files each need a private Valkey cache. A cache generation change in another file can invalidate the warm entry being measured. Rate limiting and Bloom filters retain their original endpoints.

The [anonymous GET inventory](../../backend/api/statement-anonymous.json) records exact cold and warm SQL counts for each fixture. Start a new public GET at zero warm statements. Explain every live read and any increase in review. `coldPrimary` and `warmPrimary` count successful primary pool checkouts separately and default to zero. A single transaction can run several statements on one checkout. Keep [write-evicted cache fills](../overview/architecture/reference-tier-3-backend-valkey-cache.md#filling) on the primary. Clear refill markers left by the fixture's own writes before measuring a warm read.

Set `httpCache` to `public` for a shared response, `conditional` for a route whose public fixture has private variants, or `bypass` for a no-store response. The last two need a `cacheReason`. Cover private variants in the owning route suite. The [Worker dispatch test](../../cloudflare-worker/src/__tests__/anonymous-get-cache.test.mts) checks the same inventory before origin headers are available. Give a `workerBypass` reason only when the Worker skips dispatch entirely. An origin can refuse storage after dispatch.

### Anonymous warm reads

The December 2026 local profile for [#10675](https://github.com/vouchington/vouchington/issues/10675) exercised 88 GET fixtures against the API with a private Valkey. After the cache and fixture fixes, 57 used no warm SQL. The remaining 31 are grouped below. Hits count keys from Valkey `cache:call` events during the warm requests. Each of these 31 fixtures had zero reported key misses. Counts describe one pass over fixtures and give no production frequency or edge hit rate.

| Warm routes                 | GETs | Primary checkouts | Replica checkouts | Key hits | Live work                                                   |
| --------------------------- | ---: | ----------------: | ----------------: | -------: | ----------------------------------------------------------- |
| Communities                 |    8 |                 0 |                 8 |       20 | List membership, questions, members and pins                |
| Users                       |    7 |                 0 |                15 |       20 | Collection privacy and rows, landing pages and indexability |
| Posts                       |    3 |                 0 |                 5 |       10 | Ancestor visibility, image placements and active disputes   |
| Topics and entity relations |    4 |                 0 |                 5 |       16 | Relation pages and experience summaries                     |
| Lists                       |    2 |                 2 |                 1 |        1 | Current list visibility on primary, item page on replica    |
| Stories and RSS items       |    2 |                 0 |                 5 |        9 | Story membership, linked posts and embeds                   |
| Membership plans            |    1 |                 1 |                 0 |        0 | Current payment catalog                                     |
| Search                      |    1 |                 0 |                 1 |       11 | Current public lists                                        |
| Federation and discovery    |    3 |                 0 |                 4 |        2 | Federation status, actor key and user count                 |

If deployed miss volume warrants more work, measure story membership and shared RSS embeds first. Resolve current visibility before returning any retained IDs. Keep list access checks, owner privacy and payment decisions live. See [#8833](https://github.com/vouchington/vouchington/issues/8833) for the tradeoffs and [#9941](https://github.com/vouchington/vouchington/issues/9941) for the separate sidecar freshness decision.

### Running budget files locally

For a local Bun diagnostic, initialize the backend worktree, load its test environment, and ensure Docker is available. From the repository root, list the budget files, run one file or run the entire project.

```sh
source .env
bun --no-env-file test-helpers/bun-test/platform-stats.mts --list
bun --no-env-file test-helpers/bun-test/platform-stats.mts backend/api/v1/platform-stats/platform-stats.test.mts --junit platform-stats.junit.xml
bun --no-env-file test-helpers/bun-test/platform-stats.mts --batch /tmp/budget-reports --coverage
```

Pass a new directory to `--batch`. Each file gets a subdirectory with JUnit XML and optional LCOV. The Bun parent prepares the stores and AWS and GCS emulators once. Every file runs in its own Bun process with a fresh private Valkey container that the parent removes after the run. A batch runs one file at a time by default. Set `--workers 2` or `--workers 3` if the machine has room for multiple containers and processes.

When a backend-unit selection includes any budget file, CI reserves the first shard for the entire Bun batch with one worker. The manual `bun_budget_trial` dispatch runs just this shard with diagnostics and coverage. Run `pnpm exec vitest run --project backend-platform-stats-cache` for comparison.

On that shard the private cache is the `platform-stats-valkey` job service, which the runner creates before the tests (`PLATFORM_STATS_VALKEY_URL`). Each file starts from a flushed server with zeroed command counts, so the batch takes one worker. A slow Docker daemon then delays job setup instead of failing a `docker create` deadline (#11184). Without the variable, each file creates and removes its own container.

## Fixtures

- Persisted usernames use `safeUsername()` and persisted emails use `createUniqueTestEmail()`. A bare `Math.random()` suffix can be all-numeric, which collides with phone-number route matching, or exceed the length limit.
- **ANN (pgvector) fixtures.** Approximate index scans make "fixture appears in results" a recall assertion. Give each row its own `makeNearbyEmbedding()` (identical vectors form an unreachable cluster); test sessions set `hnsw.ef_search` to the maximum so scans are effectively exhaustive.
- **Query-plan assertions.** A plan assertion inside the shared dirty database is the exception: parallel writers drift planner statistics and flip join order. New plan gates belong in the `explain-analyze` suite, which has an isolated container with no concurrent writers. When it must be the exception, the analyze step must cover every relation in the plan including join partners (the compiler enforces that a step exists; auditing its coverage is manual), capture only the one statement with `captureScopedTestQueries()` because process-global capture also records in-process worker SQL, and assert values that print the actual plan on failure. If a plan test flakes a fourth time, move it to `explain-analyze`.
- **Test-root hygiene.** Create temporary directories with `mkdtemp` under `RUNNER_TEMP` or `os.tmpdir()`, never `/tmp`, a fixed path, or a workspace directory: persistent CI runners keep `.git` directories and other artifacts that corrupt `existsSync` and recursive `readdir` results.
- When an async-generator mock completes or fails without streaming values, put `yield* []` right before the terminal `return` or `throw`, after parameter capture.
- Capture a deliberate async failure released by a lock or barrier immediately with `.catch(error => error)` and assert it after the holder finishes, so no assertion promise rejects unobserved.

## Live GlideMQ workers must not leak across isolate:false files

`backend-data-stores` runs forks with `isolate: false`, so importing a `createWorker(...)` singleton starts a real consumer for every later file in that fork. The test shim's `add()` blocks until attached workers drain the job, so once a worker is attached, `getJobs('waiting')` is deterministically empty and a failing job makes the enqueue call itself throw.

- Look enqueued jobs up by the returned id (`readEnqueuedJob`) or read all states (`readAllQueueJobs`), never `waiting` alone. A state list that omits `failed` turns a broken processor into "no job was enqueued". An unscoped absence assertion over an all-state read must follow `obliterate()` in the same test or gain a scoping predicate.
- `vitest.setup.glide-mq-workers.mts` allowlists the workers that may stay live. Close every other worker the file creates; the runtime attachment guard attributes a missed close to the owning file but does not close anything.
- A queue is exposed if any file in the same Vitest project attaches a worker to it; check the project's `include` and `exclude` globs, not just whether a workers test exists.
- The shim is fork-local, so cross-process locks add contention without isolating anything.

### Checking worker ownership with Bun

For an isolated Bun diagnostic, use `--parallel=1 --isolate` and add `--preload ./test-helpers/bun-test/worker-attachment-guard.mts` **after** the repository preload and all project setup files. This snapshots the workers that setup intentionally attached. The guard reports any new attachments after the file's own cleanup. With `--no-isolate`, Bun runs preload cleanup only once per worker, so a later file can inherit a consumer and the report can blame the wrong file.

When testing `vi.resetModules()` with the in-memory queue, add `--preload ./test-helpers/bun-test/resettable-workers.mts` **before** the repository preload. Keep the attachment guard last. The first preload loads the published worker factory and testing modules under local module IDs so Bun resets their queues with the application. The guard retains each generation's attachment check until file cleanup. Only workers present in the initial setup are allowed to remain attached. Use this diagnostic only for the in-memory adapter. It creates virtual paths in coverage reports.

Run the self-contained check with `bun --no-env-file test-helpers/bun-test/run.mts ci-tools test-helpers/bun-worker-attachment-guard.test.mts`. It uses the in-memory queue adapter. The `backend-data-stores` project also needs its database and emulators.

### Run backend data-store tests under Bun

From an initialized backend worktree on Linux with its test database, Valkey and test environment ready, pass explicit paths from the backend-data-stores project and a new report directory.

```sh
bun --no-env-file test-helpers/bun-test/data-stores.mts --reports /tmp/store-results backend/data-stores/psql/cursors.test.mts
```

The diagnostic starts the data stores and AWS and GCS emulators once. It closes each file’s setup stores after the final queue drain. It runs up to 16 files at a time with two isolated Bun workers, then replaces the workers to limit memory growth. On a host with more memory, add `--workers 3` to run batches of 24 files. Both modes budget eight files per worker on average. Larger batches reduce process starts but retain more memory before each restart. Each numbered subdirectory contains its own JUnit and LCOV files by default. Set `VITEST_COVERAGE_ENABLED=false` to collect JUnit alone. A failed batch stops the run. Use a fresh directory when repeating it.

To measure setup reuse, add `--shared` and choose a new report directory. Each process runs up to 16 files with `--parallel=1 --no-isolate`. The coordinator runs at most two processes at once, or three with `--workers 3`. As each process finishes, the coordinator starts a new one for the next 16 files. On failure it stops starting batches and waits for active processes to finish. Bun 1.5 runs preload teardown after each file with higher internal parallelism, which closes pools that later files still use.

Shared children default to ten connections per PostgreSQL read or write pool.
Three processes can therefore hold up to 60 read and write connections combined,
excluding auxiliary pools. This bounds idle connections after concurrent work,
but queries may queue sooner. Set a nonempty `PG_TEST_POOL_MAX` to compare
pool sizes. Isolated runs keep their existing defaults.

The shared diagnostic checks worker attachments, drains queues and restores dynamic config fields at file boundaries. Store shutdown runs once per process. Module state can survive across files. Compare case names, coverage and SQL checks against the isolated run and repeat in a different order before drawing conclusions.

CI runs store files with three shared Bun processes on pull requests, merge groups and main. An explicit no-mistakes list restricts each shard to its assigned files. Without a list, the runner partitions each project’s sorted inventory across ordinary shards. Each batch starts with fresh leak history. CI still checks the whole shard for SQL leaks, merges JUnit and LCOV reports and applies the usual coverage gates. With coverage enabled, shard 1 supplies zero-line V8 records once, even when reserved for the statement budget. With coverage off, each batch still records JUnit and timings. Local runs do not publish CI artifacts.

For a hosted comparison, dispatch **Backend Uncredentialed Docker Tests** twice on the same commit. Enable only `bun_store_trial` for shared Bun workers and only `vitest_store_control` for the Vitest baseline. The normal shard planner assigns the full suite. The budget project keeps its reserved shard. Each ordinary shard runs its store files alongside the existing native projects, then checks the database for leaks. Download `bun-store-trial-<shard>` for the merged timing, JUnit and LCOV reports and, for Bun, individual store batch JUnit files. Compare file and full test names before using the measurements. Trial results stay out of main timing history and the patch coverage gate.

### Checking TCP growth in isolated Bun workers

On Linux, run `bun --no-env-file test-helpers/bun-test/run.mts ci-tools test-helpers/bun-fork-leak.test.mts` for retained and promptly closed loopback controls. The Bun fork leak guard intersects open descriptors with the worker's network namespace in procfs. Unsupported platforms and unreadable tables fail the check. The IPv6 table may be absent on kernels without IPv6.

Coordinators that preload `vitest.setup.fork-leak-detection.mts` under Bun must pass a fresh private directory as an absolute `BUN_TEST_FORK_LEAK_DIR` and remove it after the child exits. Each worker replays its own completed checkpoints after file isolation resets the detector. Use bounded batches since replay time grows with the history. A worker fails if its journal would exceed 4 MiB. A failed append rolls back to the last completed newline and fails the checkpoint. On Linux, the Bun guard matches registered PostgreSQL streams to active TCP socket inodes using the stream handle's file descriptor. It checks the descriptor again on each sample to avoid claiming a reused descriptor. Missing identities and unrelated socket growth remain visible to the detector. This does not change which runner owns CI.

The diagnostic history covers up to eight checkpoints. Shared Bun workers keep it
across files. With `--isolate`, it covers only the current file, even when the
detector replays earlier files to reach a verdict. Each checkpoint shows total TCP sockets, idle PostgreSQL clients,
non-idle or connecting clients and waiting requests. An unknown pool count means
metrics were unavailable. The separate socket ownership and turnover history uses
the final handshake sample. The detector can select an earlier sample while a
socket is unresolved, so the two TCP totals can differ. Both histories show idle
clients.

The leak check itself does not count an idle client of a registered pool. A pool
opens connections when queries run in parallel and keeps them for reuse, up to its
size limit, so their number says nothing about a leak. The same holds for a
connection to the AWS Emulator that a client's HTTP agent lists as free. The
`baseline` and `current` values in a failure leave these sockets out and can be
lower than the history totals. Pool clients that were never returned, emulator
responses that were never read, all other sockets and other resource types still
count.

The consecutive sample counts group currently active sockets by their latest
PostgreSQL ownership. Each column counts identities seen in at least that many
consecutive final samples, starting with one. For example, `pg 6, 2, 1` means
six registered sockets are active, two also appeared in the preceding sample
and one appeared in all three. Late registration keeps the same identity.
A missing sample breaks continuity. Persistence alone does not prove a leak.

## Fake timers must be restored after every test

Fake timers are process-global. Under `isolate: false` a missing `vi.useRealTimers()` leaks into every later file in the fork. A root `afterEach` guard fails the test and restores real timers. When a spy wraps a fake timer global, call `vi.restoreAllMocks()` before `vi.useRealTimers()`, or the spy's restore callback reinstalls the fake later.

## Failure injection uses a query executor

Pass a throwing `QueryExecutor` (`rejectQuery`) through the production query option to the targeted write. The wrapper is scoped to one test call, so it does not affect concurrent tests. Never install schema objects such as triggers for failure injection: they lock shared tables and can outlive a failed cleanup.

## AWS calls reach the AWS Emulator

[Runtime image pulls on macOS](reference-tests-vitest-projects.md#aws-emulator-on-macos)

Test projects that are not credentialed point every AWS SDK client at one local [AWS Emulator](https://github.com/aws/aws-emulator) per Vitest process, so a test exercises real requests, signatures, presigned URLs, and stored state instead of a stubbed `send`. Credentials, endpoint, and the emulator's per-run certificate come from the environment; the only module override is the shared dual-stack client setting, because the SDK refuses a custom endpoint with dual-stack enabled. The emulator is in memory, shared by every fork, and never reset, so a test owns its objects through a unique key prefix or its own bucket and asserts on that state. Failures come from real conditions (a missing key or bucket) wherever the emulator produces them. The emulator does not run model inference, so Vertex AI calls use recorded HTTP fixtures. It enforces same-account pass-role and bucket policies, but authorization against real AWS policies and accounts stays in the non-gating credentialed projects.

## Stuck statements and Valkey budgets

Tests bound each session with `statement_timeout`, and errored slow queries log a `[pg-query-failed] annotation=...` line, so a `57014` alongside that line is the intended, diagnosable outcome of a hung statement; follow the named annotation. DB-backed projects raise `VALKEY_REQUEST_TIMEOUT_MS` because the production fail-fast budget is too small under coverage-instrumented multi-fork contention; do not add per-test retries for ordinary Valkey commands.
