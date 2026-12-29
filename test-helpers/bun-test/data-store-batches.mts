import { mkdirSync, mkdtempDisposableSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendDataStoreTestDefaults } from '../vitest-config/backend-data-projects.mts'
import { checkBunSkips } from './junit.mts'
import { runWebChild } from './web-child.mts'

export function storeWorkerCount(value = '2'): 2 | 3 {
  if (value === '2') return 2
  if (value === '3') return 3
  throw new Error('Expected --workers 2 or 3 exactly once')
}

// Fresh worker processes bound accumulated memory. The parent retains the same
// database and emulators across batches. Never give Bun an empty selection.
export async function runStoreBatches(
  reports: string,
  files: string[],
  run = runWebChild,
  count: 2 | 3 = 2,
) {
  const size = count * 8
  // Bun executes preload afterAll hooks in reverse. Keep the setup graph alive
  // for the attachment check and the shared queues' final drain.
  const setup = [...backendDataStoreTestDefaults.setupFiles]
  const workers = setup.indexOf('./test-helpers/vitest.setup.glide-mq-workers.mts')
  if (workers < 1) throw new Error('Expected the shared worker preload after store setup')
  setup.splice(workers, 0, fileURLToPath(import.meta.resolve('./store-cleanup.mts')))
  for (let offset = 0; offset < files.length; offset += size) {
    const directory = join(reports, String(offset / size + 1))
    mkdirSync(directory)
    const junit = join(directory, 'junit.xml')
    using history = mkdtempDisposableSync(join(tmpdir(), 'bun-store-leaks-'))
    const result = await run(
      'bun',
      [
        '--no-env-file',
        'test',
        '--isolate',
        `--parallel=${count}`,
        '--timeout=5000',
        '--preload',
        './test-helpers/bun-test/resettable-workers.mts',
        '--preload',
        './test-helpers/bun-test/preload.mts',
        ...setup.flatMap(file => ['--preload', file]),
        '--preload',
        './test-helpers/bun-test/worker-attachment-guard.mts',
        '--reporter=junit',
        `--reporter-outfile=${junit}`,
        '--coverage',
        '--coverage-reporter=lcov',
        `--coverage-dir=${directory}`,
        ...files.slice(offset, offset + size).map(file => `./${file}`),
      ],
      { env: { ...process.env, BUN_TEST_FORK_LEAK_DIR: history.path } },
    )
    if (result.status !== 0) return result.status
    for (const path of [junit, join(directory, 'lcov.info')]) {
      if (!statSync(path).size) throw new Error(`Empty batch report: ${path}`)
    }
    checkBunSkips(junit)
  }
  return 0
}

if (import.meta.main) {
  const [reports, count, ...files] = process.argv.slice(2)
  if (!process.env.BUN_TEST_AWS_EMULATOR || !process.env.BUN_TEST_GCS_ENDPOINT || !files.length)
    throw new Error('Use the data-stores diagnostic to prepare services and select files')
  process.exitCode = await runStoreBatches(reports, files, runWebChild, storeWorkerCount(count))
}
