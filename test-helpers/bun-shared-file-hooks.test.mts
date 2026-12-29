import { spawnSync } from 'node:child_process'
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function runFiles(source: string, cleanup = '') {
  using root = mkdtempDisposableSync(join(tmpdir(), 'bun-shared-hooks-'))
  const hooks = import.meta.resolve('./bun-test/shared-file-hooks.mts')
  writeFileSync(
    join(root.path, 'preload.mts'),
    `
      import { registerSharedFileHooks } from ${JSON.stringify(hooks)}
      import { appendFileSync } from 'node:fs'
      import { basename } from 'node:path'
      registerSharedFileHooks(file => {
        appendFileSync('events', 'start ' + basename(file) + '\\n')
        return async () => {
          await Bun.sleep(1)
          appendFileSync('events', 'end ' + basename(file) + '\\n')
          ${cleanup}
        }
      })
    `,
  )
  const files = ['./a.test.mts', './b.test.mts']
  for (const file of files) writeFileSync(join(root.path, file), source)
  const result = spawnSync(
    process.versions.bun ? process.execPath : 'bun',
    [
      '--no-env-file',
      'test',
      '--parallel=1',
      '--no-isolate',
      '--preload',
      './preload.mts',
      ...files,
    ],
    { cwd: root.path, encoding: 'utf8' },
  )
  const events = readFileSync(join(root.path, 'events'), 'utf8').trim().split('\n')
  return { ...result, events }
}

// Exercise the actual guard and queue adapter. Stand in for the two setup files
// that need live services, keeping their file-boundary callbacks observable.
function runGuard(leak: boolean) {
  using root = mkdtempDisposableSync(join(tmpdir(), 'shared-store-guard-'))
  const setup = join(root.path, 'setup.mts')
  writeFileSync(
    setup,
    `
    import { beforeAll } from 'vitest'
    Bun.plugin({
      name: 'offline-store-setup',
      setup(build) {
        build.onLoad({filter: /vitest\\.setup\\.dynamic-config-isolation\\.mts$/}, () => ({
          loader: 'object', exports: { snapshotFileConfigs() {
            const original = globalThis.field
            return () => { globalThis.field = original }
          } }
        }))
        build.onLoad({filter: /vitest\\.setup\\.leak-attribution\\.mts$/}, () => ({
          loader: 'object', exports: { startSharedLeakAttribution(file) {
            beforeAll(() => { globalThis.attributed = file })
          } }
        }))
      }
    })
  `,
  )
  const files = ['first', 'second'].map(name => join(root.path, `${name}.test.mts`))
  for (const file of files)
    writeFileSync(
      file,
      `
    import { expect, it } from 'vitest'
    import { Worker } from 'glide-mq'
    import { getOrCreateQueue } from ${JSON.stringify(import.meta.resolve('@vouchington/worker-runtime/testing'))}
    const queue = getOrCreateQueue('background')
    const initial = globalThis.field
    globalThis.field = 'override'
    it('starts clean', async () => {
      expect(globalThis.attributed).toBe(import.meta.path)
      expect(initial).toBeUndefined()
      expect(await queue.getJob('parked')).toBeFalsy()
      await queue.add('delayed', {}, { jobId: 'parked', delay: 60000 })
      expect(await queue.getJob('parked')).toBeTruthy()
      if (${leak}) new Worker('extra-consumer', async () => {})
    })
  `,
    )
  return spawnSync(
    process.versions.bun ? process.execPath : 'bun',
    [
      '--no-env-file',
      'test',
      '--parallel=1',
      '--no-isolate',
      '--preload',
      fileURLToPath(import.meta.resolve('./bun-test/preload.mts')),
      '--preload',
      setup,
      '--preload',
      fileURLToPath(import.meta.resolve('./bun-test/shared-store-guard.mts')),
      ...files,
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        BUN_TEST_SHARED_STORES: '1',
        VITEST_FORK_LEAK_DETECTION: 'off',
        VITEST_FILE_PROGRESS_FILE: '',
      },
    },
  )
}

describe('Bun shared file hooks', () => {
  it('restores fields, drains parked jobs and starts attribution in both files with leak detection off', () => {
    const result = runGuard(false)
    expect(result.stderr).toContain('2 pass')
    expect(result.status).toBe(0)
  })

  it('attributes a leaked worker to the first file', () => {
    const result = runGuard(true)
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/Shared worker cleanup failed for .*first\.test\.mts/)
    expect(result.stderr).toContain('extra-consumer')
  })

  it('awaits cleanup after file hooks and before collecting the next shared file', () => {
    const result = runFiles(`
    import { afterAll, expect, it, vi } from 'vitest'
    import { appendFileSync } from 'node:fs'
    appendFileSync('events', 'collect\\n')
    afterAll(() => appendFileSync('events', 'afterAll\\n'))
    it('starts clean', () => {
      expect(process.env.SHARED_HOOK_STUB).toBeUndefined()
      vi.stubEnv('SHARED_HOOK_STUB', 'set')
      vi.resetModules()
    })
  `)
    expect(result.status).toBe(0)
    expect(result.events).toEqual([
      'start a.test.mts',
      'collect',
      'afterAll',
      'end a.test.mts',
      'start b.test.mts',
      'collect',
      'afterAll',
      'end b.test.mts',
    ])
  })

  it('flushes collection failures at the next file and at worker shutdown', () => {
    const result = runFiles("throw new Error('collection failed')")
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('collection failed')
    expect(result.events).toEqual([
      'start a.test.mts',
      'end a.test.mts',
      'start b.test.mts',
      'end b.test.mts',
    ])
  })

  it('blocks the next file after cleanup fails and reports the original file', () => {
    const result = runFiles(
      "import { it } from 'vitest'; it('passes', () => {})",
      "throw new Error('cleanup failed')",
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(
      /Shared worker cleanup failed for .*a\.test\.mts: Error: cleanup failed/,
    )
    expect(result.events).toEqual(['start a.test.mts', 'end a.test.mts'])
  })
})
