import { createRequire } from 'node:module'

import {
  cruise,
  type ICruiseResult,
  type IForbiddenRuleType,
  type IRegularForbiddenRuleType,
} from 'dependency-cruiser'
import { describe, expect, it } from 'vitest'
import './fixtures/typescript-reachability/type-only-edge.mts'
import './fixtures/typescript-reachability/unrelated-runtime.mts'

const require = createRequire(import.meta.url)

const fixtureRoot = 'backend/dependency-cruiser-rules/__tests__/fixtures/typescript-reachability'

const { noApiFixturesTypescriptReachability } =
  require('../api-fixtures-typescript-reachability.cjs') as {
    noApiFixturesTypescriptReachability: IRegularForbiddenRuleType
  }

const fixtureRule: IForbiddenRuleType = {
  ...noApiFixturesTypescriptReachability,
  from: { ...noApiFixturesTypescriptReachability.from, path: `^${fixtureRoot}/` },
}

async function violationsFor(rule: IForbiddenRuleType, entrypoint: string) {
  const result = await cruise([entrypoint], {
    // This direct-edge rule needs each explicit root's imports, not their dependency graphs.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['main', 'types', 'typings'],
    },
    maxDepth: 1,
    moduleSystems: ['es6', 'cjs'],
    ruleSet: { forbidden: [rule] },
    tsConfig: { fileName: 'backend/tsconfig.json' },
    tsPreCompilationDeps: true,
    validate: true,
  })
  const cruiseResult = result.output as ICruiseResult
  return cruiseResult.summary.violations.map(({ from, rule: violationRule, to }) => ({
    from,
    rule: violationRule.name,
    to,
  }))
}

describe('no-api-fixtures-typescript-reachability', () => {
  it('covers all fixture helpers without exemptions', () => {
    expect(noApiFixturesTypescriptReachability.from).toEqual({
      path: '^backend/test-helpers/api-fixtures/',
    })
  })

  it('ignores a type-only compiler edge', async () => {
    await expect(violationsFor(fixtureRule, `${fixtureRoot}/type-only-edge.mts`)).resolves.toEqual(
      [],
    )
    await expect(
      violationsFor(
        noApiFixturesTypescriptReachability,
        'backend/test-helpers/api-fixtures/contract-schema.mts',
      ),
    ).resolves.toEqual([])
  })

  it('rejects a runtime compiler import', async () => {
    const violations = await violationsFor(fixtureRule, `${fixtureRoot}/unrelated-runtime.mts`)
    expect(violations).toEqual([
      expect.objectContaining({
        from: `${fixtureRoot}/unrelated-runtime.mts`,
        rule: 'no-api-fixtures-typescript-reachability',
      }),
    ])
  })
})
