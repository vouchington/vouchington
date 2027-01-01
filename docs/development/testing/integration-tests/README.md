# Integration Tests

Source entrypoint: [integration-tests/README.md](../../../../integration-tests/README.md). Web suite: [web integration tests](web/README.md).

Fetch-based full-stack (`integration-tests/web/`, project `web-integration`) and API-helper (`integration-tests/web-api/`, project `web-api`) tests. Browser, hydration, and interaction tests belong in [`playwright/`](../playwright/README.md).

## Run the API helpers

CI runs the `web-api` project under Bun. The Node coordinator initializes data stores and the local AWS emulator once per shard. One Bun worker loads the project setup files, including the PostgreSQL scope guard, in Vitest config order.

With the local test environment exported and the worktree database migrated, run one file from the repository root. Omit the file path for the full project.

```bash
bun --no-env-file test-helpers/bun-test/run.mts web-api integration-tests/web-api/web-lib-api-helpers.test.mts
```

Run `pnpm run test:web-api` locally with Bun. Use `pnpm exec vitest run --project web-api` for comparison with Vitest.
