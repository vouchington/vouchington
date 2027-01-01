import { mkdirSync, statSync } from 'node:fs'
import { matchesGlob, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { backendDataStoreTestDefaults } from '../vitest-config/backend-data-projects.mts'
import { storeWorkerCount } from './data-store-batches.mts'
import { runWebChild } from './web-child.mts'

const root = resolve(import.meta.dirname, '../..')
export async function runDataStores(args: string[], run = runWebChild) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      reports: { type: 'string' },
      workers: { type: 'string', multiple: true },
      shared: { type: 'boolean' },
      'forward-clock': { type: 'boolean' },
    },
  })
  const workers = storeWorkerCount(values.workers?.join(','))
  if (!values.reports || !positionals.length)
    throw new Error('Expected --reports <new directory> and backend-data-stores test paths')

  const { default: config } = values['forward-clock']
    ? await import('../../ci/forward-clock.vitest.config.mts')
    : await import('../../vitest.config.mts')
  const project = config.test?.projects?.find(
    entry =>
      typeof entry === 'object' && 'test' in entry && entry.test?.name === 'backend-data-stores',
  )
  const test =
    project && typeof project === 'object' && 'test' in project ? project.test : undefined
  if (
    !test?.include ||
    !test.exclude ||
    test.runner !== './test-helpers/vitest.runner.backend-data-guards.mts' ||
    !isDeepStrictEqual(test.globalSetup, [
      './test-helpers/vitest.setup.data-stores.mts',
      './backend/test-helpers/vitest.setup.aws-emulator-server.mts',
      './backend/test-helpers/vitest.setup.gcs-emulator-server.mts',
    ]) ||
    !isDeepStrictEqual(test.setupFiles, backendDataStoreTestDefaults.setupFiles) ||
    test.testTimeout !== 5000 ||
    test.hookTimeout !== 5000
  )
    throw new Error('Unsupported backend-data-stores setup in vitest.config.mts')

  const files = positionals.map(path => relative(root, resolve(path)))
  const seen = new Set<string>()
  for (const file of files) {
    if (
      seen.has(file) ||
      !test.include.some(glob => matchesGlob(file, glob)) ||
      test.exclude.some(glob => matchesGlob(file, glob)) ||
      !statSync(resolve(root, file), { throwIfNoEntry: false })?.isFile()
    )
      throw new Error(`Duplicate or unowned backend-data-stores file: ${file}`)
    seen.add(file)
  }

  // A fresh directory prevents stale reports from hiding an incomplete run.
  const reports = resolve(values.reports)
  mkdirSync(reports)
  console.warn('Each batch starts new workers with fresh leak history.')
  if (values.shared)
    console.warn(
      'Shared workers retain module state across files. Verify results against isolated runs.',
    )
  const result = await run(
    'bun',
    [
      '--no-env-file',
      'test-helpers/bun-test/run-with-aws-emulator.mts',
      'aws-gcs',
      'bun',
      '--no-env-file',
      fileURLToPath(import.meta.resolve('./data-store-batches.mts')),
      reports,
      String(workers),
      ...(values.shared ? ['--shared'] : []),
      ...(values['forward-clock'] ? ['--forward-clock'] : []),
      ...files,
    ],
    {
      cwd: root,
      setup: async () => {
        Object.assign(process.env, test.env, { BUN_TEST_PROJECT_ALIASES: '[]' })
        await import('./register-backend-aliases.mts')
        const stores = await import('../vitest.setup.data-stores.mts')
        try {
          await stores.setup()
        } catch (err) {
          try {
            await stores.teardown()
          } catch (cleanupErr) {
            throw new AggregateError([err, cleanupErr], 'Store setup and teardown failed', {
              cause: cleanupErr,
            })
          }
          throw err
        }
        return () => stores.teardown()
      },
    },
  )
  return result.status
}

if (import.meta.main) process.exitCode = await runDataStores(process.argv.slice(2))
