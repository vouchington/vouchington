import { mkdtempDisposableSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import picomatch from 'picomatch'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { runStoreBatches } from '../../test-helpers/bun-test/data-store-batches.mts'
import vitestConfig from '../../vitest.config.mts'
import { trackedFiles } from '../tracked-files.mts'

const configDirectory = 'test-helpers/vitest-config/'
const testPlanPath = '.no-mistakes/testPlan/default.yml'

type Framework = 'playwright' | 'vitest'

function loadTriggers(framework: Framework) {
  const config = parse(readFileSync(testPlanPath, 'utf8')) as Record<
    Framework,
    { fullSuiteTriggers: { triggers: { paths: string[]; targets?: string[] }[] } }
  >
  return config[framework].fullSuiteTriggers.triggers
}

describe('test-plan triggers', () => {
  const sharedRunner = './test-helpers/vitest.runner.shared-db-scope-guard.mts'
  const dataRunner = './test-helpers/vitest.runner.backend-data-guards.mts'
  const cacheRunner = './test-helpers/vitest.runner.platform-stats-cache.mts'

  it.each([false, true])('covers store worker preloads (shared=%s)', async shared => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-triggers-'))
    const paths = loadTriggers('vitest')
      .filter(trigger => trigger.targets?.includes('backend-data-stores'))
      .flatMap(trigger => trigger.paths)
    const status = await runStoreBatches(
      root.path,
      ['backend/fixture.test.mts'],
      async (_, args) => {
        const files = args
          .flatMap((arg, i) => (arg === '--preload' ? [relative(process.cwd(), args[i + 1]!)] : []))
          .filter(file => file.startsWith('test-helpers/bun-test/'))
        expect(files.length).toBeGreaterThan(0)
        expect(paths).toEqual(expect.arrayContaining(files))
        return { status: 1 }
      },
      2,
      shared,
    )
    expect(status).toBe(1)
  })

  it('selects backend-data-stores when its Bun launcher, preload or shared guards change', () => {
    const triggers = loadTriggers('vitest')
    const files = [
      'data-stores',
      'data-store-batches',
      'register-backend-aliases',
      'run-with-aws-emulator',
      'web-child',
      'junit',
      'preload',
      'resettable-workers',
      'store-cleanup',
      'shared-store-guard',
      'shared-file-hooks',
      'worker-attachment-baseline',
      'worker-attachment-guard',
      'worker-attachment-checks',
      'fork-leak',
      'fork-leak-history',
      'socket-history',
    ]
    const unselected = files.filter(file => {
      const path = `test-helpers/bun-test/${file}.mts`
      return !triggers.some(
        ({ paths, targets }) => paths.includes(path) && targets?.includes('backend-data-stores'),
      )
    })
    expect(unselected).toEqual([])
  })

  it.each([
    { file: sharedRunner, runners: [sharedRunner, dataRunner, cacheRunner] },
    { file: dataRunner, runners: [dataRunner] },
    { file: cacheRunner, runners: [cacheRunner] },
  ])('selects the projects using $file or a subclass', ({ file, runners }) => {
    const projects = vitestConfig.test?.projects as { test?: { runner?: string; name?: string } }[]
    const expected = projects.flatMap(({ test }) =>
      test?.name && test.runner && runners.includes(test.runner) ? [test.name] : [],
    )
    expect(expected.length).toBeGreaterThan(0)
    const trigger = loadTriggers('vitest').find(({ paths }) => paths.includes(file.slice(2)))
    expect(trigger?.targets?.toSorted()).toEqual(expected.toSorted())
  })

  it('runs the web projects when only the route catalog changes', () => {
    const trigger = loadTriggers('vitest').find(({ paths }) =>
      paths.includes('localization/catalog/routes.json'),
    )

    expect(trigger?.targets).toEqual(
      expect.arrayContaining(['web', 'web-api', 'web-storybook', 'web-storybook-browser']),
    )
  })

  it('runs the page sweeps when only the route catalog changes', () => {
    const trigger = loadTriggers('playwright').find(({ paths }) =>
      paths.includes('localization/catalog/routes.json'),
    )

    expect(trigger?.targets).toEqual(expect.arrayContaining(['route-sweep', 'route-a11y']))
  })

  it.each([
    'backend/services/users/authentication.mts',
    'backend/services/users/email-auth-rate-limits.mts',
    'backend/services/users/email-reauth.mts',
  ])('runs the reauthentication dialog when only %s changes', file => {
    const trigger = loadTriggers('playwright').find(({ paths }) => paths.includes(file))

    expect(trigger?.targets).toEqual(['reauth-dialog'])
  })

  it('matches every tracked Vitest config file with a trigger', () => {
    const files = trackedFiles(process.cwd(), [configDirectory])
    expect(files.length).toBeGreaterThan(0)

    const triggers = loadTriggers('vitest').map(({ paths }) =>
      paths.map(path => {
        const trimmed = path.trim()
        const excluded = trimmed.startsWith('!')
        const glob = (excluded ? trimmed.slice(1) : trimmed).trim().replace(/^(?:\.\/)+/, '')
        // The planner lets a single star match separators, and includes dotfiles.
        const matches = picomatch(glob, { bash: true, dot: true, noext: true, nonegate: true })
        return { excluded, matches }
      }),
    )
    const unmatched = files.filter(
      file =>
        !triggers.some(
          patterns => patterns.findLast(({ matches }) => matches(file))?.excluded === false,
        ),
    )

    expect(unmatched).toEqual([])
  })
})
