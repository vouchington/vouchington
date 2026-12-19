import { readFileSync } from 'node:fs'

import picomatch from 'picomatch'
import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

import { runtimePathFilters } from '../test-helpers/path-filter-test-fixtures.mts'

type Step = {
  'timeout-minutes'?: number
  id?: string
  if?: string
  run?: string
  'continue-on-error'?: boolean
  uses?: string
  with?: { filters?: string; 'predicate-quantifier'?: string; 'fetch-depth'?: number }
}
type Workflow = {
  jobs?: Record<
    string,
    { 'timeout-minutes'?: number; outputs?: Record<string, string>; steps?: Step[] }
  >
}

function matches(filterName: 'build-backend' | 'build-web', paths: string[]): boolean {
  const globs = runtimePathFilters[filterName]
  if (!globs) throw new Error(`missing ${filterName} path filter`)
  return paths.some(path => globs.every(glob => picomatch.isMatch(path, glob, { dot: true })))
}

function detectionContract(path: string) {
  const workflow = load(readFileSync(path, 'utf8')) as Workflow
  const detect = workflow.jobs?.['detect-image-publication']
  const step = detect?.steps?.find(candidate => candidate.id === 'image-paths')
  return {
    filters: step?.with?.filters,
    output: detect?.outputs?.publish,
    predicateQuantifier: step?.with?.['predicate-quantifier'],
  }
}

describe('image publication intent', () => {
  it.each(['backend', 'web'] as const)(
    'bounds the %s publication selector checkout instead of fetching every branch and tag',
    group => {
      const workflow = load(readFileSync(`.github/workflows/main-${group}.yml`, 'utf8')) as Workflow
      const checkout = workflow.jobs?.['detect-image-publication']?.steps?.find(step =>
        step.uses?.startsWith('actions/checkout@'),
      )
      expect(checkout?.with?.['fetch-depth']).toBe(1)
    },
  )

  it.each(['backend', 'web'])('retries the %s base fetch before filtering paths', group => {
    const workflow = load(readFileSync(`.github/workflows/main-${group}.yml`, 'utf8')) as Workflow
    const steps = workflow.jobs?.['detect-image-publication']?.steps ?? []
    const index = steps.findIndex(step => step.id === 'image-paths')
    expect(index).toBeGreaterThanOrEqual(2)
    const fetch = {
      run: expect.stringMatching(
        /^timeout [0-9]+s git .*fetch --depth=1 --no-tags origin "\$BASE"$/,
      ),
      env: { BASE: '${{ needs.gate.outputs.base }}', GH_TOKEN: '${{ github.token }}' },
    }
    expect(steps[index - 2]).toMatchObject({
      ...fetch,
      id: 'fetch-base',
      if: "needs.gate.outputs.base != ''",
      'continue-on-error': true,
    })
    expect(steps[index - 1]).toMatchObject({
      ...fetch,
      if: "needs.gate.outputs.base != '' && steps.fetch-base.outcome != 'success'",
    })
    expect(steps[index - 1]?.['continue-on-error']).toBeUndefined()
  })

  it.each([
    'main-cloudflare-worker',
    'main-lambdas',
    'main-storybook',
    'docs-publish',
    'sync-articles',
  ])('retries the %s base fetch within the detection budget', file => {
    const workflow = load(readFileSync(`.github/workflows/${file}.yml`, 'utf8')) as Workflow
    const job = workflow.jobs?.['detect-changes']
    const steps = job?.steps ?? []
    const index = steps.findIndex(step => step.uses?.startsWith('dorny/paths-filter@'))
    const fetch = `timeout 25s git -c credential.helper='!gh auth git-credential' fetch --depth=1 --no-tags origin "$BASE"`
    expect(steps[index - 1]).toMatchObject({
      id: 'fetch-base',
      if: "needs.gate.outputs.base != ''",
      'timeout-minutes': 1,
      env: { BASE: '${{ needs.gate.outputs.base }}', GH_TOKEN: '${{ github.token }}' },
      run: `${fetch} ||\n  ${fetch}\n`,
    })
    expect(steps[index - 1]?.['continue-on-error']).toBeUndefined()
    expect(steps[index]).toMatchObject({ with: { base: '${{ needs.gate.outputs.base }}' } })
    const minutes = steps.reduce((sum, step) => sum + (step['timeout-minutes'] ?? Infinity), 0)
    expect(job?.['timeout-minutes']).toBe(4)
    expect(minutes).toBeLessThanOrEqual(4)
  })

  it.each([
    ['pnpm-lock.yaml', true, true],
    ['backend/services/example.mts', true, false],
    ['localization/catalog/en.json', true, false],
    ['backend/scripts/build/compile-backend-binaries.mts', true, false],
    ['backend/scripts/build/compile-runtime-files.mts', true, false],
    ['web/app/page.tsx', false, true],
    ['.dockerignore', true, true],
    ['backend/services/example.test.mts', false, false],
    ['web/app/page.test.tsx', false, false],
    ['backend/README.md', false, false],
    ['web/README.md', false, false],
    ['ci/curl-to.sh', true, true],
    ['ci/resolve-published-images.sh', true, true],
    ['ci/resolve-published-images.test.mts', false, false],
    ['api-contracts/v1/request-contracts.json', true, false],
    ['api-fixtures/package.json', true, false],
    ['.github/workflows/publish-backend-images.yml', true, false],
    ['.github/workflows/publish-web-images.yml', false, true],
  ])('classifies %s for queue and main publication', (path, backend, web) => {
    expect(matches('build-backend', [path])).toBe(backend)
    expect(matches('build-web', [path])).toBe(web)
  })

  it('keeps cumulative queue changes without letting test-only entries request fallback', () => {
    const changed = ['backend/services/example.test.mts', 'web/app/page.tsx']
    expect(matches('build-backend', changed)).toBe(false)
    expect(matches('build-web', changed)).toBe(true)
  })

  it.each(['backend', 'web'] as const)('uses the shared dorny filter owner in main-%s', group => {
    expect(detectionContract(`.github/workflows/main-${group}.yml`)).toEqual({
      filters: '.github/ci-path-filters.yml',
      output: expect.stringContaining('steps.image-paths.outputs'),
      predicateQuantifier: 'every',
    })
  })
})
