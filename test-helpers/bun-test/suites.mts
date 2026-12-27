type Suite = {
  // Vitest's `isolate: false` keeps one module registry per worker; `--no-isolate` is the same.
  isolate: boolean
  timeoutMs: number
  bail?: number
  maxWorkers?: number
  emulators?: 'aws' | 'aws-gcs'
  // Resolve the `browser` exports of packages. Always on when the project's environment is a DOM.
  browserExports?: boolean
}

export const suites: Record<string, Suite> = {
  'backend-no-data-mocks': { isolate: true, timeoutMs: 5_000, bail: 3, emulators: 'aws-gcs' },
  'backend-real-glide-mq': { isolate: true, timeoutMs: 5_000, bail: 3, emulators: 'aws' },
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
  'cloudflare-worker-mocks': { isolate: true, timeoutMs: 5_000 },
  'cloudflare-worker': { isolate: false, timeoutMs: 5_000 },
  lambdas: { isolate: false, timeoutMs: 5_000, bail: 3, emulators: 'aws' },
  'lambdas-mocks': { isolate: true, timeoutMs: 5_000 },
  // Opt-in full-stack diagnostic. CI still uses Vitest for this project.
  'web-integration': { isolate: false, timeoutMs: 5_000, bail: 3 },
  web: { isolate: true, timeoutMs: 5_000 },
  // A Node project whose files render client components, some under a per-file jsdom comment.
  'web-storybook': { isolate: true, timeoutMs: 5_000, browserExports: true },
}
