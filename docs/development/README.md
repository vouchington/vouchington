# Development

Each `dev/` script's usage text is its command contract; the
[vouchington-local-dev skill](../../.agents/skills/vouchington-local-dev/SKILL.md) is the agent
procedure for full-site startup and browser validation.

- **Views can't be replaced with `CREATE OR REPLACE`:** `pnpm --dir backend db:migrate -- --forced`
  drops all managed views first and recreates them from `backend/data-stores/psql/views/`.

## Reference index

- [CI](ci/README.md)
- [PostgreSQL](postgresql/README.md)
- [Valkey](valkey/README.md)
- [Static analysis](quality/static-code-analysis/README.md)
- [Playwright](testing/playwright/README.md)
- [Storybook](testing/storybook/README.md)
- [Integration tests](testing/integration-tests/README.md)
- [Dev environment](local-development/README.md)
- [Tests and checks](tests.md)
- [Dependency updates](dependency-updates.md)
- [System dependencies](system-dependencies.md)
- [Local environment variables](local-env-vars.md)
- [Local service status and provider setup](local-services.md)
- [Runtime timeouts](runtime-timeouts.md)
- [Linters and static analysis](reference-tests-linters-and-static-analysis.md)
- [Test parallel safety](reference-tests-parallel-safety-and-test-root-hygiene.md)
- [OpenTelemetry — Local Tracing](opentelemetry.md)
- [Adding a Trusted/Credentialed CI Job](reference-ci-adding-a-trusted-credentialed-ci-job.md)
- [CI Job Conditions](reference-ci-ci-job-conditions.md)
- [Destructive Manual Workflows](reference-ci-destructive-manual-workflows.md)
- [Adding a new pinned binary](reference-dependency-updates-adding-a-new-pinned-binary.md)
- [Frozen-install policy](reference-dependency-updates-frozen-install-policy.md)
- [Manually maintained pins](reference-dependency-updates-manually-maintained-pins.md)
- [Supply-chain policy](reference-dependency-updates-supply-chain-policy.md)
- [Explain Test Selection and Vitest Ownership](reference-explain-test-selection-and-vitest-ownership.md)
- [E2E and Visual](reference-tests-e2e-and-visual.md)
- [Local Web Validation Recovery](reference-tests-local-web-validation-recovery.md)
- [Schema Checks](reference-tests-schema-checks.md)
- [Vitest Mock Typing](reference-tests-vitest-mock-typing.md)
- [Vitest Projects](reference-tests-vitest-projects.md)
- [API Fixtures](testing/backend/api-fixtures.md)
- [Translation catalog and locale checks](reference-tests-translation-catalog-and-locale-checks.md)
- [Public post eligibility](../overview/architecture/reference-post-lifecycle-public-eligibility.md)
