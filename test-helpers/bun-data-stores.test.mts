import { existsSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runStoreBatches } from './bun-test/data-store-batches.mts'
import { runDataStores } from './bun-test/data-stores.mts'
import { backendDataStoreTestDefaults } from './vitest-config/backend-data-projects.mts'

const selected = Array.from({ length: 33 }, (_, i) => `backend/service-${i}.test.mts`)

describe('Bun data-store diagnostic', () => {
  const owned = 'backend/data-stores/psql/cursors.test.mts'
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

  it('restarts workers with ordered guards, private histories and distinct reports', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-batches-'))
    const histories = new Set<string>()
    const sizes: number[] = []
    const assigned: string[] = []
    const status = await runStoreBatches(root.path, selected, async (command, args, options) => {
      expect(command).toBe('bun')
      expect(args).toContain('--isolate')
      expect(args).toContain('--parallel=2')
      expect(args.flatMap((arg, i) => (arg === '--preload' ? [args[i + 1]] : []))).toEqual([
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
      expect(args).toContain(`--coverage-dir=${dir}`)
      writeFileSync(junit, '<testsuites/>')
      writeFileSync(join(dir, 'lcov.info'), 'end_of_record')
      return { status: 0 }
    })
    expect(status).toBe(0)
    expect(sizes).toEqual([16, 16, 1])
    expect(assigned).toEqual(selected.map(file => `./${file}`))
    expect(histories.size).toBe(3)
    for (const history of histories) expect(existsSync(history)).toBe(false)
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
