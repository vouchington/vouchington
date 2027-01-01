# Vitest Projects

[Back to Tests and Checks](tests.md#vitest-projects)

## Local project groups

The root `pnpm run test:*` project groups use Bun for whole suites and exact paths. For example,
`pnpm run test:web -- web/.storybook/post-detail-aside-aliases.test.ts` runs one file. The launcher
uses Vitest project ownership, so an exact path outside the selected group cannot start an
unrelated project. It runs projects in sequence and stops on failure. The backend groups retain
the same credential requirements. Use `test:backend:default` to exclude the live providers.

Use `--coverage` for Bun LCOV at `coverage/lcov.info`. This combines records across the selected
projects and batches. Storybook, directory and substring filters, Vitest-specific switches such
as `-t`, and combined JUnit or timing reports still use Vitest. Coverage of individual statement
budget files also uses Vitest because the Bun launcher collects coverage only for the full batch.

## AWS Emulator on macOS

Local macOS tests reuse the pinned public runtime image. If it is missing, setup pulls it anonymously with a temporary Docker config on the active Docker endpoint (`DOCKER_HOST` takes precedence). This avoids login keychain errors in SSH and background sessions.

## Timeouts

A test that spawns a child process with its own timeout keeps that timeout strictly below its project's `testTimeout`, and reports the child's signal and timeout state instead of coercing a kill into a generic failure; use `runProcess` from `dev/test-helpers/run-process.mts`.

A first exec of a freshly written executable is expensive on macOS, especially under full-suite load, while re-execing it is cheap. A harness that writes fresh fake executables per test can burn a child's timeout budget under load. Build and warm one set of fakes per file in `beforeAll` and hand each test a symlink.

## Queue shim and the real transport

Backend projects alias `glide-mq` to an inline test shim whose drain is event-driven with a bounded watchdog below the test budget. Its in-memory state and deduplication do not establish production transport ordering or retry-backoff timing: assert production queue options directly and use integration tests for transport behavior. `backend-real-glide-mq` is the narrow exception for a transport contract the shim cannot establish. It runs only `*.real-glide.mock.test.mts` against the worktree Valkey under an isolated key prefix and random queue names, so it cannot consume jobs from the worker fleet or a concurrent run. The shim's watchdog does not cover that real transport. Shared harness waits for a terminal worker event therefore carry their own named deadline under the project test budget, so a stalled worker fails the owning wait instead of leaving the shard to the runner.

## Pools, Isolation, and Vitest 5

Keep per-project `pool` and `isolate` explicit; Vitest diagnostics hints never suggest changing an explicit option. `pool: 'threads'` is not a drop-in for the `isolate: false` backend projects because `valkey-glide` NAPI and PostgreSQL pools do not belong in `worker_threads`. Shared-fork leak rules are in [Parallel-Safety](reference-tests-parallel-safety-and-test-root-hygiene.md#live-glidemq-workers-must-not-leak-across-isolatefalse-files). Do not enable further Vitest knobs because a blog table or `vitest doctor` says they are faster; enable one only when a specific project's `Duration` line shows the matching phase dominating.

Tooling setup files apply their environment to `process.env` in place (`replaceEnvInPlace`, `ci/tooling-test-env.mts`). Never reassign `process.env` in a setup file: `vi.stubEnv` unsets variables with `delete` on the original object, so a replacement object leaks stubbed variables between tests.

### Contents

- <a id="explain-test-selection-and-vitest-ownership"></a>[Explain Test Selection and Vitest Ownership](reference-explain-test-selection-and-vitest-ownership.md)
- <a id="project-name-reference"></a>[Project Name Reference](reference-project-name-reference.md)
