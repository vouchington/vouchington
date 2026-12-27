import { globSync } from 'node:fs'
import { stringify } from 'yaml'
import { coverageConfigForScope } from '../test-helpers/vitest-config/coverage-config.mts'
import { filterBunCoverage } from './filter-bun-coverage.mts'

const runtime = 'cloudflare-worker/scripts/wrangler/runtime.mts'
const devServer = 'lambdas/dev-server.mts'
const sources = '**/*.{mts,ts,tsx}'

interface Pool {
  include: string[]
  exclude?: string[]
  min: number
  baselineFile?: string
}

// Each area downloads only its own reports. Keep portability paths with their producing suite.
const pools: Record<string, Pool[]> = {
  backend: [
    { include: [`email-templates/${sources}`], min: 100 },
    {
      include: [`backend/${sources}`],
      exclude: ['backend/scripts/**'],
      min: 95,
      baselineFile: 'static-code-analysis/crap-baseline.json',
    },
  ],
  web: [
    { include: [`web/lib/api/${sources}`], min: 100 },
    { include: [`web/${sources}`], exclude: ['web/storybook/**', 'web/lib/api/**'], min: 80 },
  ],
  tooling: [{ include: [runtime, devServer, `ts-shared/${sources}`], min: 100 }],
  'cloudflare-worker': [
    { include: [`cloudflare-worker/${sources}`], exclude: [runtime], min: 100 },
  ],
  lambdas: [{ include: [`lambdas/${sources}`], exclude: [devServer], min: 100 }],
}

export function areaCoverageRules(area: string, base: string, head: string, lcovFiles: string[]) {
  if (!Object.hasOwn(pools, area)) throw new Error(`Unknown coverage area: ${area}`)
  const { exclude } = coverageConfigForScope(undefined)
  return {
    rules: pools[area].flatMap(pool => {
      const files = {
        scope: 'repository',
        include: pool.include,
        exclude: [...(exclude ?? []), ...(pool.exclude ?? [])],
      }
      return [
        {
          ...files,
          rule: 'coverage-patch',
          options: {
            aggregate: 'diff',
            min: pool.min,
            base,
            head,
            ignoreWhitespaceEol: true,
            lcovFiles,
          },
        },
        {
          ...files,
          rule: 'crap',
          options: {
            scope: { kind: 'diff', base },
            max: 30,
            baselineFile: pool.baselineFile,
            unknownCoverage: 'complexity',
            lcovFiles,
          },
        },
      ]
    }),
  }
}

if (import.meta.main) {
  const [, , area, base, head] = process.argv
  if (!area || !base || !head) throw new Error('Expected coverage area, base and head')
  const files = globSync('coverage-artifacts/**/lcov.info').toSorted()
  filterBunCoverage(files)
  process.stdout.write(stringify(areaCoverageRules(area, base, head, files)))
}
