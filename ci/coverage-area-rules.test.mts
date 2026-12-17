import picomatch from 'picomatch'
import { describe, expect, it } from 'vitest'
import { areaCoverageRules } from './coverage-area-rules.mts'

const areas = ['backend', 'web', 'tooling', 'lambdas', 'cloudflare-worker']
const rules = areas.flatMap(area =>
  areaCoverageRules(area, 'base', 'head', ['coverage-artifacts/shard/lcov.info']).rules.map(
    rule => ({
      area,
      ...rule,
      matches: picomatch(rule.include, { ignore: rule.exclude }),
    }),
  ),
)

describe('PR patch coverage', () => {
  it.each([
    ['backend/api/handler.mts', 'backend', 95],
    ['email-templates/welcome.tsx', 'backend', 100],
    ['web/components/card.tsx', 'web', 80],
    ['web/lib/api/client.ts', 'web', 100],
    ['cloudflare-worker/index.mts', 'cloudflare-worker', 100],
    ['lambdas/image-resize/main.mts', 'lambdas', 100],
    ['lambdas/dev-server.mts', 'tooling', 100],
    ['cloudflare-worker/scripts/wrangler/runtime.mts', 'tooling', 100],
    ['ts-shared/utils/index.mts', 'tooling', 100],
  ] as const)('checks %s in exactly one pool', (path, area, min) => {
    expect(rules.filter(rule => rule.matches(path))).toMatchObject([
      {
        area,
        rule: 'coverage-patch',
        options: {
          base: 'base',
          head: 'head',
          aggregate: 'diff',
          min,
          ignoreWhitespaceEol: true,
          lcovFiles: ['coverage-artifacts/shard/lcov.info'],
        },
      },
      {
        area,
        rule: 'crap',
        options: {
          scope: { kind: 'diff', base: 'base' },
          max: 30,
          unknownCoverage: 'complexity',
          lcovFiles: ['coverage-artifacts/shard/lcov.info'],
        },
      },
    ])
  })

  it.each([
    'web/storybook/story.tsx',
    'backend/scripts/check.mts',
    'backend/dev.mts',
    'backend/api/handler.test.mts',
    'web/components/test-helpers/setup.ts',
    'lambdas/image-resize/scripts/build.mts',
    'web/types.d.ts',
    'web/README.md',
    'static-code-analysis/rule.mts',
  ])('exempts %s', path => {
    expect(rules.filter(rule => rule.matches(path))).toEqual([])
  })

  it('rejects an unknown owner', () => {
    expect(() =>
      areaCoverageRules('docs', 'base', 'head', ['coverage-artifacts/shard/lcov.info']),
    ).toThrow('Unknown coverage area')
  })
})
