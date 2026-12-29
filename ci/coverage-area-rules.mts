import { execFileSync } from 'node:child_process'
import { globSync, lstatSync } from 'node:fs'
import picomatch from 'picomatch'
import { stringify } from 'yaml'
import { coverageConfigForScope } from '../test-helpers/vitest-config/coverage-config.mts'
import { coverageSources, executableLines, filterBunCoverage } from './filter-bun-coverage.mts'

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
const backendPool = {
  include: [`backend/${sources}`],
  exclude: ['backend/scripts/**'],
  min: 95,
  baselineFile: 'static-code-analysis/crap-baseline.json',
}

const pools: Record<string, Pool[]> = {
  backend: [{ include: [`email-templates/${sources}`], min: 100 }, backendPool],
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

function backendMapTargets(base: string, head: string, bunOnly: Set<string>) {
  if (!bunOnly.size) return []
  const matches = picomatch(backendPool.include, {
    ignore: [...(coverageConfigForScope(undefined).exclude ?? []), ...backendPool.exclude],
  })
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', process.cwd(), ...args], { encoding: 'utf8' })
  const changed = git(
    'diff',
    '--no-renames',
    '--diff-filter=AM',
    '--name-only',
    '-z',
    '--end-of-options',
    base,
    head,
    '--',
    'backend/',
  )
  const paths = changed
    .split('\0')
    .filter(path => bunOnly.has(path) && matches(path) && !picomatch.scan(path).isGlob)
  if (!paths.length) return []
  // The provider reads the worktree. Never project a different revision's
  // statement map onto the line numbers in a pull request's reports.
  if (
    git('rev-parse', 'HEAD') !==
    git('rev-parse', '--verify', '--end-of-options', `${head}^{commit}`)
  )
    throw new Error('Backend coverage requires the requested head to be checked out')
  git('diff', '--quiet', 'HEAD', '--', ...paths)
  return paths.filter(path => lstatSync(path).isFile())
}

if (import.meta.main) {
  const [, , area, base, head] = process.argv
  if (!area || !base || !head) throw new Error('Expected coverage area, base and head')
  const files = globSync('coverage-artifacts/**/lcov.info').toSorted()
  const { vitestLines, bunOnly } = coverageSources(files)
  const targets = area === 'backend' ? backendMapTargets(base, head, bunOnly) : []
  filterBunCoverage(files, vitestLines, await executableLines(targets))
  process.stdout.write(stringify(areaCoverageRules(area, base, head, files)))
}
