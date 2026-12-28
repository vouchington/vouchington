import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function runFiles(source: string, isolation: '--isolate' | '--no-isolate' = '--isolate') {
  const directory = mkdtempSync(join(tmpdir(), 'bun-worker-guard-'))
  try {
    const report = join(directory, 'report.xml')
    const setup = join(directory, 'setup.mts')
    const guarded = join(directory, 'guarded.test.mts')
    const clean = join(directory, 'clean.test.mts')
    writeFileSync(
      setup,
      `
import { Worker } from 'glide-mq'
new Worker('intentional-worker', async () => {})
`,
    )
    writeFileSync(guarded, source)
    writeFileSync(
      clean,
      `
import { afterAll, it } from 'vitest'
import { Worker } from 'glide-mq'
const worker = new Worker('owned-worker', async () => {})
afterAll(() => worker.close())
it('closes its worker during teardown', () => {})
`,
    )
    const result = spawnSync(
      process.versions.bun ? process.execPath : 'bun',
      [
        '--no-env-file',
        'test',
        '--parallel=1',
        isolation,
        '--preload',
        './test-helpers/bun-test/preload.mts',
        '--preload',
        setup,
        '--preload',
        fileURLToPath(import.meta.resolve('./bun-test/worker-attachment-guard.mts')),
        '--reporter=junit',
        `--reporter-outfile=${report}`,
        guarded,
        clean,
      ],
      { cwd: join(import.meta.dirname, '..'), encoding: 'utf8', timeout: 4_000 },
    )
    if (result.error) throw result.error
    return { status: result.status, output: result.stderr, junit: readFileSync(report, 'utf8') }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('Bun worker attachment guard', () => {
  it('allows intentional workers and waits for file cleanup', () => {
    const { status, junit } = runFiles(`
import { it } from 'vitest'
it('has no extra workers', () => {})
`)
    expect(status).toBe(0)
    expect(junit).toContain('tests="2" assertions="0" failures="0" skipped="0"')
  })

  it('rejects a worker shared by multiple files instead of misattributing leaks', () => {
    const { status, output } = runFiles(
      "import { it } from 'vitest'; it('shares a worker', () => {})",
      '--no-isolate',
    )
    expect(status).toBe(1)
    expect(output).toContain('Worker attachment checks require Bun file isolation')
  })

  it('attributes a second worker on an intentional queue to its own file', () => {
    const { status, output, junit } = runFiles(`
import { it } from 'vitest'
import { Worker } from 'glide-mq'
it('leaks a worker', () => { new Worker('intentional-worker', async () => {}) })
`)
    expect(status).toBe(1)
    expect(output).toContain('- intentional-worker')
    expect(junit).toContain('guarded.test.mts" tests="2" assertions="0" failures="1"')
    expect(junit).toContain('clean.test.mts" tests="1" assertions="0" failures="0"')
    expect(junit).toContain(
      '<failure type="Error" message="[vitest-glide-mq-worker-attachment-leak]',
    )
  })

  it('retains collection errors alongside workers attached during import', () => {
    const { status, junit } = runFiles(`
import { Worker } from 'glide-mq'
new Worker('collection-worker', async () => {})
throw new Error('collection failure')
`)
    expect(status).toBe(1)
    expect(junit).toContain('message="collection failure"')
    expect(junit).toContain('- collection-worker')
    expect(junit).toContain('clean.test.mts" tests="1" assertions="0" failures="0"')
  })
})
