import { spawnSync } from 'node:child_process'
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

describe('Bun shared file hooks', () => {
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
