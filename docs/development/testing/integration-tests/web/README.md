# Web Integration Tests

Source entrypoint: [integration-tests/web/README.md](../../../../../integration-tests/web/README.md). Read [AGENTS.md](../../../../../integration-tests/web/AGENTS.md) before changing suite setup, artifacts, data ownership, tracing, or failure behavior.

Fetch-based tests of the built application along `client -> Cloudflare Worker -> Next.js -> backend`. Use this suite, not Playwright, for status codes, redirects, route existence, headers and cache behavior, `robots.txt`/`llms.txt`, metadata, canonical links, JSON-LD, static copy, and link attributes.

- **Reserved ports.** Global setup reserves the backend, image lambda, Next.js, worker, and inspector ports outside the kernel ephemeral range. A port from `listen(0)` can be handed to a localhost connection as a source port during a child's startup, which then fails to bind with `EADDRINUSE`.
- **API helper coverage.** Every new helper in `web/lib/api/client/` or `server/` needs a case in the `web-api` route tests. Infrastructure helpers (`psql`, `valkey`) and Stripe- or S3-dependent ones are exempt.

## Compare native Bun with Vitest

CI runs the web integration suite with native Bun. The local `pnpm run test:integration:web` command also uses Bun. To compare both runners, start in an initialized web worktree with its local test environment loaded and the worktree database migrated. Build the assets once and run the engines sequentially. Both runs reserve local ports and temporarily replace the same Worker configuration.

```bash
pnpm run test:integration:web:setup
pnpm exec vitest run --project web-integration
bun --no-env-file test-helpers/bun-test/run.mts web-integration --junit web-integration-bun.junit.xml
```

For a planner selection, export the web-integration job's encoded `CI_TEST_SELECTION` and run the same shell helper used by CI. An empty selection skips the job before this step.

```bash
source ci/test-plan/vitest-args.sh
run_vitest_with_selection bun --no-env-file test-helpers/bun-test/run.mts web-integration --junit web-integration-selected.junit.xml
```

Bun hosts the global setup and trace proxy. The test process starts after the stack exports its origins. The proxy requires vouchington-tooling 11.0.1 or later so empty POST requests stay bodyless. The client follows same-origin GET and HEAD redirects explicitly so every hop passes through the network guard. Use `redirect: 'manual'` to assert the intermediate response.
