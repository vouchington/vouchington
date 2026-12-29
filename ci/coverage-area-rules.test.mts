import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import picomatch from 'picomatch'
import { describe, expect, it, onTestFinished } from 'vitest'
import { areaCoverageRules } from './coverage-area-rules.mts'
import { filterBunCoverage } from './filter-bun-coverage.mts'

describe('backend coverage across shards', () => {
  it('unions Vitest lines per source while keeping misses for a Bun-only sibling', () => {
    const directory = mkdtempSync(join(tmpdir(), 'backend-coverage-'))
    onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
    const mixed = join(directory, 'mixed.info')
    const other = join(directory, 'other.info')
    const shared = 'SF:backend/services/topics/get.mts\n'
    const sibling = 'SF:backend/services/posts/get.mts\n'
    const bun = 'DA:4,1\nDA:5,0\nDA:6,0\nLF:3\nLH:1\nend_of_record\n'
    const branch = 'DA:6,0\nBRDA:6,0,0,0\nBRF:1\nBRH:0\nend_of_record\n'
    const first = 'DA:4,0\nBRF:0\nBRH:0\nend_of_record\n'
    writeFileSync(mixed, shared + bun + sibling + bun + shared + branch)
    writeFileSync(other, shared + first)

    filterBunCoverage([mixed, other])

    const kept = 'DA:4,1\nDA:6,0\nLF:2\nLH:1\nend_of_record\n'
    expect(readFileSync(mixed, 'utf8')).toBe(shared + kept + sibling + bun + shared + branch)
    expect(readFileSync(other, 'utf8')).toBe(shared + first)
  })
})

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

  it('keeps the backend complexity baseline empty and enforces the shared limit', () => {
    const complexityRules = rules.filter(rule => rule.rule === 'crap')
    for (const rule of complexityRules) expect(rule.options.max).toBe(30)
    const baselineFile = 'static-code-analysis/crap-baseline.json'
    expect(complexityRules.filter(rule => rule.options.baselineFile)).toMatchObject([
      { area: 'backend', options: { baselineFile } },
    ])
    expect(
      complexityRules.find(rule => rule.matches('backend/services/posts/update.mts'))?.options
        .baselineFile,
    ).toBe(baselineFile)
    expect(
      JSON.parse(readFileSync(new URL(`../${baselineFile}`, import.meta.url), 'utf8')),
    ).toEqual({
      version: 1,
      entries: [],
    })
  })

  it('rejects an unknown owner', () => {
    expect(() =>
      areaCoverageRules('docs', 'base', 'head', ['coverage-artifacts/shard/lcov.info']),
    ).toThrow('Unknown coverage area')
  })
})
