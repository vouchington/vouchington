import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { loadCurrentWorktreeEnv } from './tooling-test-env.mts'
import { workerRuntimeTestingInline } from '../test-helpers/vitest-config/aliases.mts'
import { isAbnormalExit, nestedVitestExitError } from './vitest-fork-leak-preflight-exit.mts'

const execFileAsync = promisify(execFile)
const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const vitestCliPath = join(
  dirname(fileURLToPath(import.meta.resolve('vitest/package.json'))),
  'vitest.mjs',
)
const runtimeTestingPath = fileURLToPath(import.meta.resolve('@vouchington/worker-runtime/testing'))
const forkLeakSetupPath = join(repoRoot, 'test-helpers/vitest.setup.fork-leak-detection.mts')

type FixtureResult = { exitCode: number; output: string }

async function runDelayedBloomFiltersFixture(withForkLeakHook: boolean): Promise<FixtureResult> {
  const dir = await mkdtemp(join(tmpdir(), 'voucha-fork-leak-bloom-filters-'))
  try {
    const workerSetupPath = join(dir, 'worker-setup.mts')
    await Promise.all([
      writeFile(
        workerSetupPath,
        `import { Worker, getOrCreateQueue } from ${JSON.stringify(runtimeTestingPath)}
new Worker(getOrCreateQueue('bloom-filters'), async () => undefined)
`,
      ),
      writeFile(
        join(dir, 'vitest.config.mts'),
        `export default {
  resolve: { alias: [{ find: /^glide-mq$/, replacement: ${JSON.stringify(runtimeTestingPath)} }] },
  test: {
    server: { deps: { inline: ${JSON.stringify(workerRuntimeTestingInline)} } },
    pool: 'forks', maxWorkers: 1, fileParallelism: false, isolate: false,
    setupFiles: [${JSON.stringify(workerSetupPath)}${withForkLeakHook ? `, ${JSON.stringify(forkLeakSetupPath)}` : ''}],
    testTimeout: 5_000, hookTimeout: 5_000,
  },
}
`,
      ),
      // Larger file runs first under Vitest's default size-descending sequencer.
      writeFile(
        join(dir, '01-enqueue.test.mts'),
        `import { expect, it } from 'vitest'
import { getOrCreateQueue } from ${JSON.stringify(runtimeTestingPath)}

// Padding ensures Vitest runs this file before 02-observe.test.mts in the same isolate:false fork.
// ................................................................................................
// ................................................................................................
it('leaves a delayed bloom-filters rebuild parked at file end', async () => {
  const queue = getOrCreateQueue('bloom-filters')
  const job = await queue.enqueue(
    'processRebuildBloomFilter',
    { filter: 'url-blocklist' },
    { jobId: 'delayed-bloom-rebuild', delay: 60_000 },
  )
  expect(await job.getState()).toBe('delayed')
})
`,
      ),
      writeFile(
        join(dir, '02-observe.test.mts'),
        `import { expect, it } from 'vitest'
import { getOrCreateQueue } from ${JSON.stringify(runtimeTestingPath)}

it('does not see the prior file delayed bloom-filters job', async () => {
  const queue = getOrCreateQueue('bloom-filters')
  expect(await queue.getJob('delayed-bloom-rebuild')).toBeNull()
})
`,
      ),
    ])

    try {
      const { stdout, stderr } = await execFileAsync(
        process.execPath,
        [vitestCliPath, 'run', '--reporter=verbose'],
        {
          cwd: dir,
          env: {
            ...loadCurrentWorktreeEnv(repoRoot, process.env),
            CI: '',
            VITEST_FORK_LEAK_DETECTION: 'on',
            // Vitest applies this override after maxWorkers. Both files must share one queue.
            VITEST_MAX_WORKERS: '1',
          },
          timeout: 25_000,
        },
      )
      return { exitCode: 0, output: `${stdout}\n${stderr}` }
    } catch (err: unknown) {
      const failed = err as { code: number; stdout?: string; stderr?: string }
      if (isAbnormalExit(err)) throw nestedVitestExitError(err, [])
      return { exitCode: failed.code, output: `${failed.stdout ?? ''}\n${failed.stderr ?? ''}` }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function runDelayedBloomFiltersPreflight(): Promise<void> {
  const withoutHook = await runDelayedBloomFiltersFixture(false)
  if (
    withoutHook.exitCode !== 1 ||
    !withoutHook.output.includes('does not see the prior file delayed bloom-filters job')
  ) {
    throw new Error(
      `Delayed bloom-filters negative control did not fail as expected:\n${withoutHook.output}`,
    )
  }
  process.stderr.write('[tooling-preflight] delayed bloom-filters negative control confirmed\n')

  const withHook = await runDelayedBloomFiltersFixture(true)
  if (withHook.exitCode !== 0 || !withHook.output.includes('2 passed')) {
    throw new Error(
      `Fork-leak setup did not drain delayed bloom-filters jobs between files:\n${withHook.output}`,
    )
  }
  process.stderr.write('[tooling-preflight] delayed bloom-filters job drained before next file\n')
}
