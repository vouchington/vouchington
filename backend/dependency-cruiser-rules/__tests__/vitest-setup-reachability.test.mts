import { cruise, type ICruiseResult } from 'dependency-cruiser'
import { describe, expect, it } from 'vitest'
import {
  vitestSetupReachability,
  vitestSetupResolveOptions,
} from '../vitest-setup-reachability.mts'

const fixtureRoot = 'backend/dependency-cruiser-rules/__tests__/fixtures/setup-reachability'

async function violationsFor(root: string, tsConfig = 'integration-tests/tsconfig.json') {
  const result = await cruise([root], {
    tsConfig: { fileName: tsConfig },
    tsPreCompilationDeps: true,
    doNotFollow: { path: 'node_modules' },
    maxDepth: 2,
    enhancedResolveOptions: vitestSetupResolveOptions,
    moduleSystems: ['es6', 'cjs'],
    ruleSet: { forbidden: vitestSetupReachability([root]) },
    validate: true,
  })
  return (result.output as ICruiseResult).summary.violations
}

describe('vitest setup reachability', () => {
  it('rejects a transitive import of the API route tree', async () => {
    const root = `${fixtureRoot}/route-setup.mts`
    const violations = await violationsFor(root)
    expect(
      violations.some(
        violation => violation.from === root && violation.to === 'backend/api/index.mts',
      ),
    ).toBe(true)
  })

  it('allows the data-store global setup to initialize application services', async () => {
    expect(await violationsFor('test-helpers/vitest.setup.data-stores.mts')).toEqual([])
  })

  it('resolves direct and transitive shared helper service aliases', async () => {
    for (const file of ['direct-setup.mjs', 'shared-setup.mjs']) {
      const root = `test-helpers/fixtures/vitest-setup-reachability/${file}`
      const violations = await violationsFor(root)
      expect(
        violations.some(violation =>
          violation.to.startsWith('backend/services/moderation-reports/'),
        ),
      ).toBe(true)
    }
  })

  it('resolves web aliases before checking reachability', async () => {
    const root = 'web/test-helpers/fixtures/vitest-setup-reachability/web-setup.mts'
    const violations = await violationsFor(root, 'web/tsconfig.dependency-cruiser.json')
    expect(
      violations.some(
        violation =>
          violation.from === root && violation.to === 'web/components/dialog-primitives.ts',
      ),
    ).toBe(true)
  })

  it('fails when a setup import cannot be resolved', async () => {
    const root = 'test-helpers/fixtures/vitest-setup-reachability/unresolvable-setup.mjs'
    expect(await violationsFor(root)).toMatchObject([
      {
        from: root,
        to: '@services/missing-setup-fixture',
        rule: { name: 'not-to-unresolvable', severity: 'error' },
      },
    ])
  })
})
