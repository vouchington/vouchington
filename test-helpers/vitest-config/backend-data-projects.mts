import { resolveAiUsageDdlMaxWorkers } from './environment.mts'
import type { TestProjectConfiguration } from 'vitest/config'
import { backendNoDataUnitTestFiles } from './backend-no-data-unit-tests.mts'

export const backendDataStoreTestDefaults = {
  pool: 'forks' as const,
  isolate: false,
  env: { PG_TEST_STATEMENT_TIMEOUT_MS: process.env.PG_TEST_STATEMENT_TIMEOUT_MS ?? '2000' }, // Leave SQL attribution and cleanup headroom inside the project deadline.
  globalSetup: [
    './test-helpers/vitest.setup.data-stores.mts',
    './backend/test-helpers/vitest.setup.aws-emulator-server.mts',
    './backend/test-helpers/vitest.setup.gcs-emulator-server.mts',
  ],
  setupFiles: [
    // Sentry must precede glide workers' on-error preload; setup resets every isolate:false file (a test import only registers in the first cached worker file).
    './backend/test-helpers/vitest.setup.sentry-mock.mts',
    // Its dual-stack overrides only reach modules imported after it, and later setup files load the AWS clients.
    './backend/test-helpers/vitest.setup.aws-emulator.mts',
    './test-helpers/vitest.setup.request-query-timing.mts',
    './test-helpers/vitest.setup.shared-db-scope-guard.mts',
    './test-helpers/vitest.setup.psql-pool-metrics.mts',
    './test-helpers/vitest.setup.dynamic-config-isolation.mts',
    './backend/test-helpers/vitest.setup.shared-valkey-clients.mts',
    './test-helpers/vitest.setup.glide-mq-workers.mts',
    './backend/test-helpers/vitest.setup.captcha-skip.mts',
    './backend/test-helpers/vitest.setup.server-error-responses.mts',
    './backend/test-helpers/vitest.setup.request-query-profile.mts',
    './backend/test-helpers/vitest.setup.request-contract-enforcement.mts',
    './test-helpers/vitest.setup.fork-leak-detection.mts',
    './backend/test-helpers/vitest.setup.leak-attribution.mts',
  ],
  testTimeout: 5_000,
  hookTimeout: 5_000,
}

// These use the backend-mocks Sentry setup with vi.fn/vi.spyOn, not vi.mock, so no .mock.test suffix.
const backendSentrySetupTestFiles = [
  'backend/services/entity-relations/post-related-url-display-config.test.mts',
  'backend/services/mcp-tools/call-tool.test.mts',
  'backend/services/post-content-limits/config.test.mts',
  'backend/services/recaptcha/assess.test.mts',
]

const backendMocksProject = {
  extends: true,
  test: {
    pool: 'forks',
    isolate: true,
    name: 'backend-mocks',
    env: { PG_TEST_STATEMENT_TIMEOUT_MS: '2000' },
    runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
    include: [
      'backend/{agents,api,modules,data-stores,entrypoints,queues,scripts,services,sitemaps,mcp,worker-runtime,workers}/**/*.mock.test.mts',
      ...backendSentrySetupTestFiles,
    ],
    exclude: [
      '**/node_modules/**',
      '**/.git/**',
      '**/*.no-data.mock.test.mts',
      '**/*.real-glide.mock.test.mts',
      'backend/data-stores/psql/migrate.mock.test.mts',
      'backend/api/v1/images/__tests__/index.real-presigner.s3.mock.test.mts', // Real S3 presigner; collected by the credentialed backend-aws project.
    ],
    globalSetup: [
      './test-helpers/vitest.setup.data-stores.mts',
      './backend/test-helpers/vitest.setup.aws-emulator-server.mts',
    ],
    setupFiles: [
      './backend/test-helpers/vitest.setup.sentry-mock.mts', // Must precede glide workers, which preload on-error and bind the SDK.
      './backend/test-helpers/vitest.setup.aws-emulator.mts',
      './test-helpers/vitest.setup.request-query-timing.mts',
      './test-helpers/vitest.setup.shared-db-scope-guard.mts',
      './test-helpers/vitest.setup.psql-pool-metrics.mts',
      './test-helpers/vitest.setup.dynamic-config-isolation.mts',
      './test-helpers/vitest.setup.glide-mq-workers.mts',
      './backend/test-helpers/vitest.setup.server-error-responses.mts',
      './backend/test-helpers/vitest.setup.request-query-profile.mts',
      './backend/test-helpers/vitest.setup.request-contract-enforcement.mts',
      './backend/test-helpers/vitest.setup.leak-attribution.mts',
    ],
    testTimeout: 5_000,
    hookTimeout: 5_000,
  },
} satisfies TestProjectConfiguration

export const backendDataProjects: TestProjectConfiguration[] = [
  {
    extends: true,
    test: {
      ...backendDataStoreTestDefaults,
      name: 'backend-data-stores',
      // Keep this a literal array: the test planner falls back to the full suite on a function call. The route snapshot stays last so earlier vi.mock registrations apply first.
      setupFiles: [
        ...backendDataStoreTestDefaults.setupFiles,
        './backend/test-helpers/vitest.setup.production-routes.mts',
      ],
      runner: './test-helpers/vitest.runner.backend-data-guards.mts',
      include: [
        'backend/{agents,api,data-stores,entrypoints,md,queues,rss,scripts,service-registrations,services,sitemaps,mcp,worker-runtime,workers}/**/*.test.mts',
        'backend/test-helpers/election-vote-stats.test.mts',
        'backend/test-helpers/explain-analyze.test.mts',
        'backend/test-helpers/psql-pool-metrics.test.mts',
        'backend/test-helpers/post-search-query-syntax.test.mts',
        'backend/test-helpers/dynamic-config.test.mts',
        'backend/test-helpers/services/{posts,users}/test-support.test.mts',
        'backend/test-helpers/workers/entity-listeners/test-support.test.mts',
        'backend/test-helpers/entities/{bluesky-link-authorizations,login-tokens}.test.mts',
        'backend/test-helpers/playwright-seed-{assertions,rows}.test.mts',
      ],
      exclude: [
        '**/node_modules/**',
        '**/.git/**',
        '**/*.mock.test.mts',
        '**/*.real-glide.test.mts',
        ...backendNoDataUnitTestFiles,
        ...backendSentrySetupTestFiles,
        '**/*.eval.test.mts',
        '**/*.anthropic*.test.mts',
        '**/*.openai*.test.mts',
        '**/*.openrouter.test.mts',
        '**/*.s3.test.mts',
        '**/*.stripe.test.mts',
        'backend/services/browser-crawl/crawl.integration.test.mts',
        'backend/{data-stores,services}/analytics/**/*.test.mts',
        'backend/services/crawler-rss/index.redirect.test.mts',
        'backend/services/landing-page-analytics/{record-visit,record-click,get-analytics}.test.mts',
        'backend/services/jwt-session/{create,flows}.test.mts',
        'backend/data-stores/psql/__tests__/schema-*.test.mts',
        'backend/data-stores/psql/__tests__/lifecycle-integrity.test.mts',
        'backend/api/v1/platform-stats/platform-stats.test.mts',
        'backend/services/ai-usage/__tests__/record-monthly-partition.test.mts',
        'backend/services/data-retention/cleanup-ai-usage*.test.mts',
        'backend/data-stores/psql/migration-runner/{guard-and-retire-monthly-partition,review-dispute-history-retirement,rebuild-held-monthly-partition}.test.mts',
        'backend/data-stores/psql/migration-runner/__tests__/monthly-partitions.membership-history.test.mts',
      ],
    },
  },
  {
    extends: true,
    test: {
      ...backendDataStoreTestDefaults,
      name: 'backend-ai-usage-monthly-ddl',
      sequence: { groupOrder: 1 },
      maxWorkers: resolveAiUsageDdlMaxWorkers(),
      isolate: true,
      runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
      include: [
        'backend/services/ai-usage/__tests__/record-monthly-partition.test.mts',
        'backend/services/data-retention/cleanup-ai-usage*.test.mts',
      ],
      exclude: ['**/node_modules/**', '**/.git/**'],
    },
  },
  {
    extends: true,
    test: {
      ...backendDataStoreTestDefaults,
      name: 'backend-platform-stats-cache',
      env: { ...backendDataStoreTestDefaults.env, PG_TEST_STATEMENT_TIMEOUT_MS: '2000' },
      isolate: true,
      runner: './test-helpers/vitest.runner.platform-stats-cache.mts',
      include: ['backend/api/v1/platform-stats/platform-stats.test.mts'],
      exclude: ['**/node_modules/**', '**/.git/**'],
      globalSetup: backendDataStoreTestDefaults.globalSetup,
      setupFiles: backendDataStoreTestDefaults.setupFiles,
    },
  },
  {
    extends: true,
    test: {
      pool: 'forks',
      isolate: true,
      name: 'backend-postgres-schema',
      include: [
        'backend/data-stores/psql/__tests__/schema-*.test.mts',
        'backend/data-stores/psql/__tests__/lifecycle-integrity.test.mts',
      ],
      exclude: ['**/node_modules/**', '**/.git/**'],
      setupFiles: ['./test-helpers/vitest.setup.stored-secret-encryption-keys.mts'],
      testTimeout: 5_000,
      hookTimeout: 5_000,
    },
  },
  backendMocksProject,
  {
    ...backendMocksProject,
    test: {
      ...backendMocksProject.test,
      name: 'backend-migration-initializers',
      sequence: { setupFiles: 'list' },
      include: ['backend/data-stores/psql/migrate.mock.test.mts'],
      exclude: ['**/node_modules/**', '**/.git/**'],
      setupFiles: [
        './backend/test-helpers/vitest.setup.migration-initializers.mts',
        ...backendMocksProject.test.setupFiles,
      ],
      testTimeout: 5_000,
      hookTimeout: 5_000,
    },
  },
]
