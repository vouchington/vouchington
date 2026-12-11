import { resolve } from 'node:path'

// These setup roots necessarily initialize infrastructure used by every test in their projects.
// Keep exceptions scoped to the root, so unrelated setup files cannot acquire the same graph.
const setupExceptions = [
  // Initializes the shared database, dynamic configuration and bloom filters.
  'test-helpers/vitest.setup.data-stores.mts',
  // Boots and seeds the full web integration stack.
  'integration-tests/web/helpers/global-setup.mts',
  // Snapshots and restores every registered dynamic config around each test.
  'test-helpers/vitest.setup.dynamic-config-isolation.mts',
  // Starts the shared background workers required by data-backed tests.
  'test-helpers/vitest.setup.glide-mq-workers.mts',
]

function exactPaths(paths: string[]): string {
  return `^(?:${paths.map(file => RegExp.escape(file)).join('|')})$`
}

const productionTrees =
  '^(?:backend/(?:api|mcp|services|agents|workers|queues|entrypoints|md|rss|sitemaps|service-registrations)|web/(?:app|components))/'

// The route-contract setup observes this registry; the web setups bootstrap translations through
// the shared client, whose challenge dialog uses dialog primitives. No other destinations are
// exempt for these roots.
const narrowExceptions = [
  {
    name: 'vitest-request-contract-setup-no-production-reachability',
    roots: ['backend/test-helpers/vitest.setup.request-contract-enforcement.mts'],
    destination: 'backend/services/runtime-request-validation/index.mts',
  },
  {
    name: 'vitest-web-setup-no-production-reachability',
    roots: [
      'web/test-helpers/vitest.setup.web.mts',
      'web/test-helpers/vitest.setup.web-storybook.mts',
    ],
    destination: 'web/components/dialog-primitives.ts',
  },
]

export function vitestSetupReachability(setupFiles: string[]) {
  const rule = (
    name: string,
    roots: string[],
    excludedRoots: string[],
    excludedDestination?: string,
  ) => ({
    name,
    comment: 'Vitest setup files must not pull application code into every test dependency graph.',
    severity: 'error' as const,
    from: { path: exactPaths(roots), pathNot: exactPaths(excludedRoots) },
    to: {
      reachable: true as const,
      path: productionTrees,
      pathNot: [
        '(?:^|/)(?:__tests__|__fixtures__|fixtures|test-helpers)/',
        String.raw`\.(?:test|spec)\.[^/]+$`,
        ...(excludedDestination ? [exactPaths([excludedDestination])] : []),
      ],
    },
  })
  return [
    {
      name: 'not-to-unresolvable',
      severity: 'error' as const,
      from: {},
      to: { couldNotResolve: true as const },
    },
    rule('vitest-setup-no-production-reachability', setupFiles, [
      ...setupExceptions,
      ...narrowExceptions.flatMap(exception => exception.roots),
    ]),
    ...narrowExceptions.map(exception =>
      rule(
        exception.name,
        setupFiles.filter(file => exception.roots.includes(file)),
        [],
        exception.destination,
      ),
    ),
  ]
}

// Mirrors the namespace aliases used by Vitest, including imports from shared setup helpers
// outside backend's workspace package resolution.
const backendAliases = Object.fromEntries(
  Object.entries({
    '@ts-shared': 'ts-shared',
    '@modules': 'backend/modules',
    '@services': 'backend/services',
    '@agents': 'backend/agents',
    '@queues': 'backend/queues',
    '@workers': 'backend/workers',
    '@data-stores': 'backend/data-stores',
    '@voucha/api': 'backend/api',
    '@voucha/scripts': 'backend/scripts',
    '@voucha/server': 'backend/entrypoints/api',
  }).map(([alias, directory]) => [alias, resolve(directory)]),
)

// Dependency-cruiser's public type omits enhanced-resolve's supported alias option.
export const vitestSetupResolveOptions = {
  alias: backendAliases,
  exportsFields: ['exports'],
  conditionNames: ['import', 'require', 'node', 'default', 'types'],
  mainFields: ['browser', 'module', 'main', 'types', 'typings'],
}
