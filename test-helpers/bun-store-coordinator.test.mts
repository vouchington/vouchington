import { spawnSync } from 'node:child_process'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runDataStores } from './bun-test/data-stores.mts'

describe('Bun store coordinator', () => {
  it.each(['node', 'bun'])('installs the in-memory queue before %s store setup', runtime => {
    const result = spawnSync(
      runtime,
      [
        ...(runtime === 'bun' ? ['--no-env-file'] : ['--input-type=module']),
        '--eval',
        `
          await import('./test-helpers/bun-test/register-backend-aliases.mts')
          const { Queue, Worker } = await import('glide-mq')
          const adapter = await import('./test-helpers/worker-query-profile.mts')
          if (!Queue || !Worker || Queue !== adapter.Queue || Worker !== adapter.Worker) {
            throw new Error('Store setup must use the profiled queue adapter')
          }
        `,
      ],
      { encoding: 'utf8' },
    )
    expect(result.status).toBe(0)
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
          expect(command).toBe('bun')
          expect(args).toEqual([
            '--no-env-file',
            'test-helpers/bun-test/run-with-aws-emulator.mts',
            'aws-gcs',
            'bun',
            '--no-env-file',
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
})
