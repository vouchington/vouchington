import picomatch from 'picomatch'

import { describe, expect, it } from 'vitest'

import { assertNoWorkflowViolations } from '../../test-helpers/workflow-fixtures.mts'

import {
  primaryPathFilters as filters,
  runtimePathFilters as refineRuntimeWebFilters,
} from '../../test-helpers/path-filter-test-fixtures.mts'

function filterMatches(
  globs: string[],
  path: string,
  predicateQuantifier: 'some' | 'every',
  options: Parameters<typeof picomatch.isMatch>[2] = {},
): boolean {
  const matches = (glob: string) => picomatch.isMatch(path, glob, options)
  return predicateQuantifier === 'every' ? globs.every(matches) : globs.some(matches)
}

function expectFilterMatches(filterName: string, paths: string[]): void {
  const globs = filters[filterName]
  expect(globs).toBeDefined()

  const misses = paths.filter(path => !filterMatches(globs!, path, 'some'))
  assertNoWorkflowViolations(misses, `${filterName} filter misses:`)
}

function expectRefinedRuntimeFilterMatches(filterName: string, paths: string[]): void {
  const globs = refineRuntimeWebFilters[filterName]
  expect(globs).toBeDefined()

  const misses = paths.filter(path => !filterMatches(globs!, path, 'every', { dot: true }))
  assertNoWorkflowViolations(misses, `${filterName} refined filter misses:`)
}

function expectRefinedRuntimeFilterMisses(filterName: string, paths: string[]): void {
  const globs = refineRuntimeWebFilters[filterName]
  expect(globs).toBeDefined()

  const matches = paths.filter(path => filterMatches(globs!, path, 'every', { dot: true }))
  assertNoWorkflowViolations(matches, `${filterName} refined filter unexpectedly matches:`)
}

function expandBraceGlob(glob: string): string[] {
  // Refined runtime filters intentionally use one whole-glob brace group so
  // this helper can compare them directly with the primary positive filters.
  if (!glob.startsWith('{') || !glob.endsWith('}')) return [glob]
  const inner = glob.slice(1, -1)
  if (/[{}]/.test(inner)) {
    throw new Error(`Unsupported nested brace glob in CI trigger test helper: ${glob}`)
  }
  return inner.split(',')
}

const refinedRuntimeFilters = [
  'web',
  'storybook',
  'playwright',
  'web-integration',
  'build-web',
  'build-backend',
] as const

describe('Area CI triggers', () => {
  it('runs backend validation when the live MCP catalog checker changes', () => {
    expectFilterMatches('backend', [
      'ci/check-live-mcp-catalog.mjs',
      'ci/mcp-tool-file-registration.mts',
    ])
  })

  it('runs backend validation when the scheduled-job schedule checker changes', () => {
    expectFilterMatches('backend', ['ci/check-scheduled-job-schedules.mts'])
  })

  it('runs backend validation when the shipped topic CSV checker changes', () => {
    expectFilterMatches('backend', [
      'ci/check-seed-topic-csvs.mts',
      'ci/seed-topic-csv-policy.mts',
      'ci/seed-topic-csv-rows.mts',
      'ci/seed-topic-csv-feed.mts',
      'seed/ai-topics.csv',
    ])
  })

  it('runs backend validation when the generated INSERT guard changes', () => {
    expectFilterMatches('backend', [
      'ci/check-migrated-postgres-contracts.mts',
      'ci/check-topic-merge-foreign-keys.mts',
      'static-code-analysis/repo-file-policy/check-migrated-schema.mts',
      'ci/validate-generated-ddl-inserts.mts',
      'ci/generated-ddl-inserts/load-generated-config-driven-sql.mts',
    ])
  })

  it('runs PostgreSQL preparation when any no-mistakes rule fragment changes', () => {
    expectFilterMatches('backend', [
      '.no-mistakes/rules/postgres-machinery.yml',
      '.no-mistakes/rules/nested/additional-rules.yml',
    ])
  })

  it('selects backend tests for the deployed Valkey admin entrypoint without the deleted script path', () => {
    expectFilterMatches('backend', [
      'backend/entrypoints/api/valkey-admin.mts',
      'backend/services/valkey-admin/diagnostics.mts',
    ])
    expect(filterMatches(filters.backend!, 'backend/scripts/flush-valkey-scoped.mts', 'some')).toBe(
      false,
    )
  })

  it('runs Storybook for every browser-runtime input', () => {
    const runtimeInputs = [
      'pnpm-lock.yaml',
      'test-helpers/vitest-config/storybook-browser-project.mts',
      'test-helpers/vitest-config/storybook-browser-optimize-deps.mts',
      'test-helpers/vitest-config/environment.mts',
    ]

    expectFilterMatches('storybook', runtimeInputs)
    expectRefinedRuntimeFilterMatches('storybook', runtimeInputs)
  })
  it('keeps negated path-filter globs in the every-quantified refinement step', () => {
    const negated = Object.entries(filters).flatMap(([filterName, globs]) =>
      globs.flatMap(glob => (glob.startsWith('!') ? [`${filterName}: ${glob}`] : [])),
    )
    const refinedNegated = Object.entries(refineRuntimeWebFilters).flatMap(([filterName, globs]) =>
      globs.flatMap(glob => (glob.startsWith('!') ? [`${filterName}: ${glob}`] : [])),
    )

    expect(negated).toEqual([])
    expect(refinedNegated).not.toContain('web: !web/.dependency-cruiser.cjs')
    expect(refinedNegated).toContain('storybook: !web/.dependency-cruiser.cjs')
    expect(refinedNegated).toContain('storybook: !**/*.md')
    expect(refinedNegated).toContain('storybook: !web/test-helpers/**')
    expect(refinedNegated).toContain('playwright: !web/.dependency-cruiser.cjs')
    expect(refinedNegated).toContain('web-integration: !web/.dependency-cruiser.cjs')
    expect(refinedNegated).toContain('build-web: !web/.dependency-cruiser.cjs')
    expect(refinedNegated).toContain('build-web: !web/storybook/**')
    expect(refinedNegated).toContain('build-backend: !backend/test-helpers/**/*.mts')
    expect(filters['build-backend-infra']?.some(glob => glob.startsWith('!'))).toBe(false)
    expect(filters['build-web-infra']?.some(glob => glob.startsWith('!'))).toBe(false)
  })

  it('keeps refined runtime web positives in sync with primary filters', () => {
    for (const filterName of refinedRuntimeFilters) {
      const refinedPositiveGlobs = refineRuntimeWebFilters[filterName]?.filter(
        glob => !glob.startsWith('!'),
      )
      expect(refinedPositiveGlobs).toHaveLength(1)
      expect(new Set(expandBraceGlob(refinedPositiveGlobs![0]!))).toEqual(
        new Set(filters[filterName].flatMap(expandBraceGlob)),
      )
    }
  })

  it('runs backend tests for runtime queue and worker packages', () => {
    expectFilterMatches('backend', [
      'backend/entrypoints/api/package.json',
      'backend/entrypoints/worker-cpu/package.json',
      'backend/entrypoints/worker-io/package.json',
      'backend/worker-runtime/index.mts',
      'backend/queues/crawler/enqueues.mts',
      'backend/workers/crawler/workers.mts',
      'backend/api/v1/check-api-message-safety.real-glide.mock.test.mts',
      'ci/vitest/backend-queue.mts',
      '.github/workflows/backend-unit/merge.py',
      '.github/workflows/tests-backend-unit-run-backend-tests.sh',
    ])
  })

  it('runs tooling tests for workflow and tooling fixtures they validate', () => {
    expectFilterMatches('tooling', [
      '.github/workflows/backend-web.yml',
      '.github/workflows/tests-backend-unit.yml',
      '.github/workflows/checks-backend-smoke.yml',
      '.github/workflows/README.md',
      '.github/workflows/AGENTS.md',
      '.github/workflows/example.yaml',
      '.github/workflows/secret-context.test.mts',
      'ci/coverage-area-rules.mts',
      '.agents/skills/vouchington-local-dev/SKILL.md',
      'AGENTS.md',
      'docs/development/ci.md',
      'docs/prompts/SCHEDULED.md',
      'docs/prompts/README.md',
      'docs/prompts/scheduled/ci.md',
      'backend/agents/README.md',
      'docs/overview/architecture/ai-agents/README.md',
      'backend/Dockerfile',
      'backend/package.json',
      'backend/entrypoints/api/package.json',
      'backend/entrypoints/worker-cpu/package.json',
      'backend/entrypoints/worker-io/package.json',
      'backend/worker-runtime/package.json',
      'playwright.config.mts',
      'ts-shared/utils/package.json',
    ])
  })

  it('runs Lambda tests for shared dependencies, the Bun runner and AWS setup', () => {
    expectFilterMatches('lambdas', [
      'lambdas/image-resize/index.mts',
      'test-helpers/bun-test/run.mts',
      'test-helpers/bun-test/run-with-aws-emulator.mts',
      'backend/test-helpers/vitest.setup.aws-emulator.mts',
      'backend/test-helpers/vitest.setup.aws-emulator-server.mts',
      'backend/test-helpers/aws-emulator.mts',
      'backend/test-helpers/aws-emulator-pin.mts',
      'backend/test-helpers/aws-emulator-cache.mts',
      'backend/test-helpers/aws-emulator-firehose.mts',
      'backend/test-helpers/aws-emulator-media-delivery.mts',
      'backend/test-helpers/aws-emulator-forward-clock.mts',
      'backend/test-helpers/s3-test-environment.mts',
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'test-helpers/vitest-config/web-projects.mts',
      'ts-shared/utils/index.mts',
      'ts-shared/url-signing/index.mts',
    ])
  })

  it('keeps API fixture changes on their owning test jobs without waking Playwright', () => {
    const apiFixturePaths = ['api-fixtures/v1/manifest.json']
    const sharedPlaywrightInfrastructure = ['playwright/config/shared-config.mts']

    expectFilterMatches('backend', apiFixturePaths)
    expectFilterMatches('web', apiFixturePaths)
    expectRefinedRuntimeFilterMatches('web', apiFixturePaths)
    expectFilterMatches('playwright', sharedPlaywrightInfrastructure)
    expectRefinedRuntimeFilterMatches('playwright', sharedPlaywrightInfrastructure)
    expectRefinedRuntimeFilterMisses('playwright', apiFixturePaths)
    expectFilterMatches('playwright-credentialed', sharedPlaywrightInfrastructure)
  })

  it('keeps Playwright CI tooling tests and Cloudflare test support out of Playwright runtime CI', () => {
    expectRefinedRuntimeFilterMisses('playwright', [
      'ci/playwright/shard-total.test.mts',
      'cloudflare-worker/test-helpers/src/mock-env.mts',
      'cloudflare-worker/src/auth/test-jwt-fixtures.mts',
      'dev/initialize',
      'dev/test-helpers/initialize.mts',
    ])
  })
})
