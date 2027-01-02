import { mkdirSync, mkdtempDisposableSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendDataStoreTestDefaults } from '../vitest-config/backend-data-projects.mts'
import { keepRepositoryCoverage } from './repository-coverage.mts'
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
  shared = false,
  forwardClock = false,
) {
  // With --parallel > 1 Bun 1.5 reuses modules but runs the shutdown hook
  // after every file, closing the shared pools. Give each process its own batch.
  const size = shared ? 16 : count * 8
  // Local diagnostics collect coverage by default. CI explicitly disables
  // it on shards that only consume JUnit and timings.
  const coverage = process.env.VITEST_COVERAGE_ENABLED !== 'false'
  // Bun executes preload afterAll hooks in reverse. Keep the setup graph alive
  // for the attachment check and the shared queues' final drain.
  const setup = [...backendDataStoreTestDefaults.setupFiles]
  const workers = setup.indexOf('./test-helpers/vitest.setup.glide-mq-workers.mts')
  if (workers < 1) throw new Error('Expected the shared worker preload after store setup')
  setup.splice(workers, 0, fileURLToPath(import.meta.resolve('./store-cleanup.mts')))
  async function batch(offset: number) {
    const directory = join(reports, String(offset / size + 1))
    mkdirSync(directory)
    const junit = join(directory, 'junit.xml')
    using history = mkdtempDisposableSync(join(tmpdir(), 'bun-store-leaks-'))
    const result = await run(
      'bun',
      [
        '--no-env-file',
        'test',
        shared ? '--no-isolate' : '--isolate',
        `--parallel=${shared ? 1 : count}`,
        '--timeout=5000',
        '--preload',
        './test-helpers/bun-test/resettable-workers.mts',
        '--preload',
        './test-helpers/bun-test/preload.mts',
        ...setup.flatMap(file => ['--preload', file]),
        '--preload',
        shared
          ? fileURLToPath(import.meta.resolve('./shared-store-guard.mts'))
          : './test-helpers/bun-test/worker-attachment-guard.mts',
        '--reporter=junit',
        `--reporter-outfile=${junit}`,
        ...(coverage
          ? ['--coverage', '--coverage-reporter=lcov', `--coverage-dir=${directory}`]
          : []),
        ...files.slice(offset, offset + size).map(file => `./${file}`),
      ],
      {
        env: {
          ...process.env,
          BUN_TEST_FORK_LEAK_DIR: history.path,
          // Three shared processes can hold both read and write pools. Bound
          // idle bursts but leave room for the admin audit race (one holder,
          // eight concurrent requests and one lock observer).
          ...(shared ? { PG_TEST_POOL_MAX: process.env.PG_TEST_POOL_MAX || '10' } : {}),
          BUN_TEST_SHARED_STORES: shared ? '1' : '0',
        },
      },
    )
    if (result.status !== 0) return result.status
    for (const path of coverage ? [junit, join(directory, 'lcov.info')] : [junit]) {
      if (path !== junit) keepRepositoryCoverage(path)
      if (!statSync(path).size) throw new Error(`Empty batch report: ${path}`)
    }
    checkBunSkips(junit)
    return 0
  }
  // Claim a fixed slice before awaiting. Slow batches need not stall their
  // siblings. The weekly diagnostic collects failures from every batch, while
  // ordinary CI stops issuing work after the first failure.
  let next = 0
  let stopped = false
  function stop() {
    stopped = true
  }
  async function runNextBatches() {
    let failed = 0
    while (!stopped && next < files.length) {
      const offset = next
      next += size
      try {
        const status = await batch(offset)
        if (status !== 0) {
          if (!forwardClock) stopped = true
          failed ||= status
        }
      } catch (err) {
        stopped = true
        throw err
      }
    }
    return failed
  }
  // runWebChild interrupts active children. Do not launch replacements on cancellation.
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  try {
    const results = await Promise.allSettled(
      Array.from({ length: shared ? count : 1 }, runNextBatches),
    )
    let status = 0
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason
      status ||= result.value
    }
    return status
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}

if (import.meta.main) {
  const [reports, count, ...files] = process.argv.slice(2)
  const shared = files[0] === '--shared'
  if (shared) files.shift()
  const forwardClock = files[0] === '--forward-clock'
  if (forwardClock) files.shift()
  if (!process.env.BUN_TEST_AWS_EMULATOR || !process.env.BUN_TEST_GCS_ENDPOINT || !files.length)
    throw new Error('Use the data-stores diagnostic to prepare services and select files')
  process.exitCode = await runStoreBatches(
    reports,
    files,
    runWebChild,
    storeWorkerCount(count),
    shared,
    forwardClock,
  )
}
