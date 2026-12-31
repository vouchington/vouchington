import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { runStoreBatches } from './bun-test/data-store-batches.mts'
import { runDataStores } from './bun-test/data-stores.mts'
import { backendDataStoreTestDefaults } from './vitest-config/backend-data-projects.mts'

const cleanup = fileURLToPath(import.meta.resolve('./bun-test/store-cleanup.mts'))
const selected = Array.from({ length: 33 }, (_, i) => `backend/service-${i}.test.mts`)

describe('Bun data-store diagnostic', () => {
  it('rejects a skipped CI case before starting another batch', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-skips-'))
    vi.stubEnv('VITEST_CI_REPORTERS', 'run')
    try {
      await expect(
        runStoreBatches(root.path, selected, async () => {
          const dir = join(root.path, '1')
          writeFileSync(
            join(dir, 'junit.xml'),
            '<testsuites tests="2" skipped="1">\n  <testsuite skipped="0"/>\n</testsuites>',
          )
          writeFileSync(join(dir, 'lcov.info'), 'end_of_record')
          return { status: 0 }
        }),
      ).rejects.toThrow('Expected zero skipped tests')
      expect(existsSync(join(root.path, '2'))).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  const owned = 'backend/data-stores/psql/cursors.test.mts'
  it.each([
    { flags: [], count: '2' },
    { flags: ['--shared'], count: '2' },
    { flags: ['--workers', '3'], count: '3' },
  ])(
    'passes $count workers through the emulator to the batch process',
    async ({ flags, count }) => {
      using root = mkdtempDisposableSync(join(tmpdir(), 'store-launch-'))
      const reports = join(root.path, 'reports')
      const status = await runDataStores(
        [...flags, '--reports', reports, owned],
        async (command, args) => {
          expect(command).toBe(process.execPath)
          expect(args).toEqual([
            'test-helpers/bun-test/run-with-aws-emulator.mts',
            'aws-gcs',
            process.execPath,
            fileURLToPath(import.meta.resolve('./bun-test/data-store-batches.mts')),
            reports,
            count,
            ...(flags.includes('--shared') ? ['--shared'] : []),
            owned,
          ])
          return { status: 7 }
        },
      )
      expect(status).toBe(7)
    },
  )

  it.each([
    { files: [] },
    { files: [owned, `./${owned}`] },
    { files: [owned, 'backend/api/v1/platform-stats/platform-stats.test.mts'] },
  ])('rejects invalid selections before starting services ($files)', async ({ files }) => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-selection-'))
    const reports = join(root.path, 'reports')
    await expect(runDataStores(['--reports', reports, ...files])).rejects.toThrow(
      files.length ? 'Duplicate or unowned' : 'Expected --reports',
    )
    expect(existsSync(reports)).toBe(false)
  })

  it.each([['1'], ['4'], ['3', '2']])(
    'rejects unsupported worker options %s',
    async (...counts) => {
      await expect(
        runDataStores([
          ...counts.flatMap(value => ['--workers', value]),
          '--reports',
          'unused',
          owned,
        ]),
      ).rejects.toThrow('Expected --workers')
    },
  )

  it.each([2, 3] as const)(
    'restarts %i workers with ordered guards, private histories and distinct reports',
    async count => {
      using root = mkdtempDisposableSync(join(tmpdir(), 'store-batches-'))
      const histories = new Set<string>()
      const sizes: number[] = []
      const assigned: string[] = []
      const status = await runStoreBatches(
        root.path,
        selected,
        async (command, args, options) => {
          expect(command).toBe('bun')
          expect(args).toContain('--isolate')
          expect(args).toContain(`--parallel=${count}`)
          const preloads = args.flatMap((arg, i) => (arg === '--preload' ? [args[i + 1]] : []))
          expect(preloads.indexOf(cleanup)).toBeGreaterThan(0)
          expect(preloads[preloads.indexOf(cleanup) + 1]).toBe(
            './test-helpers/vitest.setup.glide-mq-workers.mts',
          )
          expect(preloads.filter(file => file !== cleanup)).toEqual([
            './test-helpers/bun-test/resettable-workers.mts',
            './test-helpers/bun-test/preload.mts',
            ...backendDataStoreTestDefaults.setupFiles,
            './test-helpers/bun-test/worker-attachment-guard.mts',
          ])
          const history = options.env?.BUN_TEST_FORK_LEAK_DIR
          if (!history) throw new Error('Missing worker history')
          expect(existsSync(history)).toBe(true)
          histories.add(history)
          const batch = args.filter(arg => arg.endsWith('.test.mts'))
          sizes.push(batch.length)
          assigned.push(...batch)
          const dir = join(root.path, String(sizes.length))
          const junit = join(dir, 'junit.xml')
          expect(args).toContain(`--reporter-outfile=${junit}`)
          expect(args.includes(`--coverage-dir=${dir}`)).toBe(
            process.env.VITEST_COVERAGE_ENABLED !== 'false',
          )
          writeFileSync(junit, '<testsuites skipped="0"/>')
          writeFileSync(join(dir, 'lcov.info'), 'end_of_record')
          return { status: 0 }
        },
        count,
      )
      expect(status).toBe(0)
      expect(sizes).toEqual(count === 2 ? [16, 16, 1] : [24, 9])
      expect(assigned).toEqual(selected.map(file => `./${file}`))
      expect(histories.size).toBe(sizes.length)
      for (const history of histories) expect(existsSync(history)).toBe(false)
    },
  )

  it('starts the next fixed slice while a slower sibling is still running', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'shared-slices-'))
    const held = Promise.withResolvers<void>()
    const started: string[][] = []
    const status = await runStoreBatches(
      root.path,
      selected,
      async (_, args) => {
        const index = started.push(args.filter(arg => arg.endsWith('.test.mts')))
        if (index === 1) await held.promise
        if (index === 3) held.resolve()
        const dir = join(root.path, String(index))
        writeFileSync(join(dir, 'junit.xml'), '<testsuites skipped="0"/>')
        writeFileSync(join(dir, 'lcov.info'), 'end_of_record')
        return { status: 0 }
      },
      2,
      true,
    )
    expect(status).toBe(0)
    expect(started.map(files => files.length)).toEqual([16, 16, 1])
    expect(started.flat()).toEqual(selected.map(file => `./${file}`))
  })

  it('stops issuing work when one shared child leaves an invalid report', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'shared-report-'))
    const result = runStoreBatches(
      root.path,
      selected,
      async (_, args) => {
        if (args.includes(`./${selected[0]}`)) return { status: 0 }
        const dir = join(root.path, '2')
        writeFileSync(join(dir, 'junit.xml'), '<testsuites skipped="0"/>')
        writeFileSync(join(dir, 'lcov.info'), 'end_of_record')
        return { status: 0 }
      },
      2,
      true,
    )
    await expect(result).rejects.toThrow('junit.xml')
    expect(existsSync(join(root.path, '3'))).toBe(false)
  })

  it('reports a missing sibling report even when the first child exits nonzero', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'shared-errors-'))
    const exits = [7, 0]
    const run = async () => ({ status: exits.shift()! })
    await expect(runStoreBatches(root.path, selected, run, 2, true)).rejects.toThrow('junit.xml')
    expect(existsSync(join(root.path, '3'))).toBe(false)
  })

  it('waits for both shared processes on failure and stops taking new batches', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'shared-stores-'))
    const batches: string[][] = []
    const sibling = Promise.withResolvers<{ status: number }>()
    const result = runStoreBatches(
      root.path,
      selected,
      async (_, args, options) => {
        expect(args).toContain('--no-isolate')
        expect(args).toContain('--parallel=1')
        expect(args).toContain(
          fileURLToPath(import.meta.resolve('./bun-test/shared-store-guard.mts')),
        )
        expect(options.env?.BUN_TEST_SHARED_STORES).toBe('1')
        batches.push(args.filter(arg => arg.endsWith('.test.mts')))
        if (batches.length === 1) return { status: 7 }
        return sibling.promise
      },
      2,
      true,
    )
    expect(batches).toHaveLength(2)
    sibling.resolve({ status: 1 })
    expect(await result).toBe(7)
    expect(batches.map(batch => batch.length)).toEqual([16, 16])
    expect(batches.flat()).toEqual(selected.slice(0, 32).map(file => `./${file}`))
  })

  it('drains the worker queue before closing the original setup stores after a reset', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-order-'))
    const setup = join(root.path, 'setup.mts')
    const drain = join(root.path, 'drain.mts')
    const test = join(root.path, 'sample.test.mts')
    writeFileSync(
      setup,
      `
      Bun.plugin({
        name: 'test-shutdown-registry',
        setup(build) {
          build.onResolve({filter: /graceful-shutdown/}, () => ({
            path: import.meta.dir + '/registry.mts',
          }))
        },
      })
    `,
    )
    writeFileSync(
      join(root.path, 'registry.mts'),
      `
      export const generation = globalThis.phase ?? 'setup'
      export function onGracefulShutdown(signal) {
        console.log('closed', generation, 'stores', signal)
      }
    `,
    )
    writeFileSync(
      drain,
      `
      import { afterAll } from 'vitest'
      afterAll(() => console.log('drained queue'))
    `,
    )
    writeFileSync(
      test,
      `
      import { expect, it, vi } from 'vitest'
      it('resets', async () => {
        globalThis.phase = 'reset'
        vi.resetModules()
        expect((await import('./registry.mts')).generation).toBe('reset')
      })
    `,
    )
    const result = spawnSync(
      'bun',
      [
        '--no-env-file',
        'test',
        '--isolate',
        '--preload',
        setup,
        '--preload',
        cleanup,
        '--preload',
        drain,
        test,
      ],
      { encoding: 'utf8' },
    )
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('drained queue\nclosed setup stores SIGTERM')
  })

  it('stops on failure and rejects missing reports after a successful exit', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-failure-'))
    expect(await runStoreBatches(root.path, selected, async () => ({ status: 7 }))).toBe(7)
    expect(existsSync(join(root.path, '2'))).toBe(false)
    using empty = mkdtempDisposableSync(join(tmpdir(), 'store-empty-'))
    await expect(
      runStoreBatches(empty.path, selected, async () => ({ status: 0 })),
    ).rejects.toThrow('junit.xml')
  })
})
