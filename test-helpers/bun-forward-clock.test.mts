import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runStoreBatches } from './bun-test/data-store-batches.mts'
import { runDataStores } from './bun-test/data-stores.mts'
const selected = Array.from({ length: 33 }, (_, i) => `backend/service-${i}.test.mts`)

describe('Bun shifted-clock store batches', () => {
  it('rejects a shifted-clock exclusion before launching the store coordinator', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-stores-'))
    await expect(
      runDataStores([
        '--forward-clock',
        '--reports',
        join(root.path, 'reports'),
        'backend/services/rss-feeds/__tests__/fetch.generated.test.mts',
      ]),
    ).rejects.toThrow('Duplicate or unowned')
  })

  it('forwards the shifted mode to the shared store batches', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-stores-'))
    const owned = 'backend/data-stores/psql/cursors.test.mts'
    const status = await runDataStores(
      ['--shared', '--forward-clock', '--reports', join(root.path, 'reports'), owned],
      async (_, args) => {
        expect(args.slice(-3)).toEqual(['--shared', '--forward-clock', owned])
        return { status: 7 }
      },
    )
    expect(status).toBe(7)
  })

  it('records the first failed batch and still runs the remaining shifted files', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-stores-'))
    const batches = vi.fn<(files: string[]) => void>()
    const status = await runStoreBatches(
      root.path,
      selected,
      async (_, args) => {
        batches(args.filter(arg => arg.endsWith('.test.mts')))
        if (args.includes(`./${selected[0]}`)) return { status: 7 }
        const dir = join(root.path, String(batches.mock.calls.length))
        writeFileSync(join(dir, 'junit.xml'), '<testsuites skipped="0"/>')
        writeFileSync(join(dir, 'lcov.info'), 'end_of_record')
        return { status: 0 }
      },
      2,
      true,
      true,
    )
    expect(status).toBe(7)
    expect(batches.mock.calls.flatMap(([files]) => files)).toEqual(
      selected.map(file => `./${file}`),
    )
  })
})
