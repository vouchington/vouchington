type Suite = {
  // Vitest's `isolate: false` keeps one module registry per worker; `--no-isolate` is the same.
  isolate: boolean
  timeoutMs: number
  bail?: number
  maxWorkers?: number
  credentialedAws?: 'real' | 'emulated'
  emulators?: 'aws' | 'aws-gcs' | 'stores-aws'
  // Resolve the `browser` exports of packages. Always on when the project's environment is a DOM.
  browserExports?: boolean
}

export const suites: Record<string, Suite> = {
  'backend-lightpanda': { isolate: false, timeoutMs: 5_000, bail: 3 },
  // A shared Bun preload only drains shared queues on worker exit. Isolate to drain after each file.
  'backend-openai': { isolate: true, timeoutMs: 5_000, bail: 3, credentialedAws: 'emulated' },
  'backend-anthropic': { isolate: true, timeoutMs: 5_000, bail: 3, credentialedAws: 'emulated' },
  'backend-aws': { isolate: true, timeoutMs: 5_000, bail: 3, credentialedAws: 'real' },
  'backend-no-data-mocks': { isolate: true, timeoutMs: 5_000, bail: 3, emulators: 'aws-gcs' },
  'backend-real-glide-mq': { isolate: true, timeoutMs: 5_000, bail: 3, emulators: 'aws' },
  'backend/analytics-integration': {
    isolate: true,
    timeoutMs: 5_000,
    bail: 3,
    emulators: 'stores-aws',
  },
  'backend-mocks': { isolate: true, timeoutMs: 5_000, bail: 3, emulators: 'stores-aws' },
  'backend-migration-initializers': {
    isolate: true,
    timeoutMs: 5_000,
    bail: 3,
    emulators: 'stores-aws',
  },
  'backend-modules': { isolate: false, timeoutMs: 5_000 },
  'backend-script-units': { isolate: true, timeoutMs: 5_000, bail: 3 },
  'backend/services/analytics': { isolate: true, timeoutMs: 5_000 },
  'backend/data-stores/analytics': { isolate: true, timeoutMs: 5_000, bail: 3, emulators: 'aws' },
  'backend-postgres-schema': { isolate: true, timeoutMs: 5_000, bail: 3 },
  'ts-shared': { isolate: false, timeoutMs: 5_000 },
  'backend-email-templates': { isolate: false, timeoutMs: 5_000 },
  'backend-contract-artifacts': { isolate: false, timeoutMs: 5_000 },
  'backend-test-helpers': { isolate: false, timeoutMs: 5_000 },
  'git-hooks': { isolate: true, timeoutMs: 5_000 },
  'i18n-extract-codemod': { isolate: true, timeoutMs: 5_000 },
  // Its tests call no-mistakes, whose lock lets one process at a time run an analysis. With more
  // workers, one slow analysis makes tests in the other processes time out waiting.
  'static-analysis-tools': { isolate: true, timeoutMs: 5_000, maxWorkers: 1 },
  'static-analysis-ast-grep': { isolate: true, timeoutMs: 5_000 },
  'docker-deploy': { isolate: true, timeoutMs: 5_000 },
  'playwright-helpers': { isolate: true, timeoutMs: 5_000 },
  'github-actions': { isolate: true, timeoutMs: 5_000 },
  'ci-tools': { isolate: true, timeoutMs: 5_000 },
  'dev-tools': { isolate: true, timeoutMs: 5_000 },
  'i18n-route-bounds': { isolate: true, timeoutMs: 5_000 },
  'cloudflare-worker-portability': { isolate: false, timeoutMs: 5_000, bail: 3 },
  'lambdas-portability': { isolate: false, timeoutMs: 5_000, bail: 3 },
  'cloudflare-worker-mocks': { isolate: true, timeoutMs: 5_000 },
  'cloudflare-worker': { isolate: false, timeoutMs: 5_000 },
  lambdas: { isolate: false, timeoutMs: 5_000, bail: 3, emulators: 'aws' },
  'lambdas-mocks': { isolate: true, timeoutMs: 5_000 },
  'web-integration': { isolate: false, timeoutMs: 5_000, bail: 3 },
  // Reuse one API graph across the shard while the Bun parent owns the stores and emulator.
  'web-api': { isolate: false, timeoutMs: 5_000, bail: 3, maxWorkers: 1, emulators: 'stores-aws' },
  web: { isolate: true, timeoutMs: 5_000 },
  // A Node project whose files render client components, some under a per-file jsdom comment.
  'web-storybook': { isolate: true, timeoutMs: 5_000, browserExports: true },
}

// Keep each supported coordinator next to the Vitest setup it replaces.
type Coordinator = {
  command: [string, ...string[]]
  globalSetup: string | string[]
  runner?: string
  requiredPreloads: string[]
}

const awsWrapper = 'test-helpers/bun-test/run-with-aws-emulator.mts'
const awsSetup = './backend/test-helpers/vitest.setup.aws-emulator-server.mts'
const awsPreload = './backend/test-helpers/vitest.setup.aws-emulator.mts'

export function coordinatorFor(project: string, suite: Suite): Coordinator | undefined {
  if (project === 'web-integration') {
    return {
      // The current trace proxy sends empty POSTs as chunked bodies under Bun (HTTP 415).
      command: ['node', 'integration-tests/web/helpers/run-bun.mts'],
      globalSetup: './integration-tests/web/helpers/global-setup.mts',
      requiredPreloads: [],
    }
  }
  if (suite.credentialedAws) {
    const stores = './test-helpers/vitest.setup.data-stores.mts'
    const realAws = suite.credentialedAws === 'real'
    return {
      command: [
        process.execPath,
        '--no-env-file',
        'test-helpers/bun-test/run-with-stores.mts',
        suite.credentialedAws,
      ],
      globalSetup: realAws ? stores : [stores, awsSetup],
      runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
      requiredPreloads: [
        './test-helpers/vitest.setup.shared-db-scope-guard.mts',
        './test-helpers/vitest.setup.glide-mq-workers.mts',
        ...(realAws ? [] : [awsPreload]),
        './test-helpers/vitest.setup.fork-leak-detection.mts',
      ],
    }
  }
  if (suite.emulators === 'stores-aws') {
    // The shared scope preload reports caught violations under Bun. Other Vitest
    // database runners have additional file or worker checks and remain unsupported.
    return {
      command: [process.execPath, '--no-env-file', awsWrapper, suite.emulators],
      globalSetup: ['./test-helpers/vitest.setup.data-stores.mts', awsSetup],
      runner: './test-helpers/vitest.runner.shared-db-scope-guard.mts',
      requiredPreloads: ['./test-helpers/vitest.setup.shared-db-scope-guard.mts', awsPreload],
    }
  }
  if (!suite.emulators) return undefined
  return {
    command: [process.execPath, '--no-env-file', awsWrapper, suite.emulators],
    globalSetup:
      suite.emulators === 'aws-gcs'
        ? [awsSetup, './backend/test-helpers/vitest.setup.gcs-emulator-server.mts']
        : awsSetup,
    requiredPreloads: [awsPreload],
  }
}
