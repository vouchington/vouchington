import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { createBunForkLeakDetector } from './bun-test/fork-leak.mts'

// A worker receives clean globals for every file. Recreate the prior high-water
// mark before continuing growth so no individual file can pass detector warmup.
const fixture = `
import { afterAll, it } from 'vitest'
import { createServer, connect } from 'node:net'
import { once } from 'node:events'
import { appendFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const order = join(process.env.BUN_TEST_FORK_LEAK_DIR, 'order')
appendFileSync(order, 'x')
const offset = (statSync(order).size - 1) * 5
const servers = []
const sockets = []
async function openPair() {
  const server = createServer()
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const accepted = once(server, 'connection')
  const client = connect(server.address().port, '127.0.0.1')
  sockets.push(client)
  const [peer] = await accepted
  sockets.push(peer)
}
async function closePairs() {
  for (const socket of sockets.splice(0)) socket.destroy()
  await Promise.all(servers.splice(0).map(server => new Promise(resolve => server.close(resolve))))
}
afterAll(closePairs)
for (let index = 1; index <= 5; index++) {
  const checkpoint = offset + index
  it('checkpoint ' + checkpoint, async () => {
    while (servers.length < checkpoint - 5) await openPair()
    if (process.env.CLOSE_PAIRS === '1') await closePairs()
  })
}
`

function runGuard(closePairs: boolean) {
  const directory = mkdtempSync(join(tmpdir(), 'bun-fork-leak-'))
  try {
    const report = join(directory, 'report.xml')
    const files = [1, 2, 3].map(index => {
      const file = join(directory, `short-${index}.test.mts`)
      writeFileSync(file, fixture)
      return file
    })
    const database = 'postgres://postgres@127.0.0.1:1/voucha-fork-leak'
    const result = spawnSync(
      process.versions.bun ? process.execPath : 'bun',
      [
        '--no-env-file',
        'test',
        '--parallel=1',
        '--isolate',
        '--preload',
        fileURLToPath(import.meta.resolve('./bun-test/resettable-workers.mts')),
        '--preload',
        fileURLToPath(import.meta.resolve('./bun-test/preload.mts')),
        '--preload',
        fileURLToPath(import.meta.resolve('./vitest.setup.fork-leak-detection.mts')),
        '--reporter=junit',
        `--reporter-outfile=${report}`,
        ...files,
      ],
      {
        cwd: join(import.meta.dirname, '..'),
        env: {
          ...process.env,
          CI: 'true',
          NODE_ENV: 'test',
          DATABASE_URL: database,
          READ_DATABASE_URL: database,
          BUN_TEST_FORK_LEAK_DIR: directory,
          VITEST_FORK_LEAK_DETECTION: 'on',
          CLOSE_PAIRS: closePairs ? '1' : '0',
        },
        encoding: 'utf8',
        timeout: 4000,
      },
    )
    if (result.error) throw result.error
    return { status: result.status, output: result.stderr, junit: readFileSync(report, 'utf8') }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('Bun Linux fork leak guard', () => {
  it('rejects a relative path for worker history', () => {
    vi.stubEnv('BUN_TEST_FORK_LEAK_DIR', 'relative')
    try {
      expect(() => createBunForkLeakDetector()).toThrow('absolute BUN_TEST_FORK_LEAK_DIR')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  const supported = process.platform === 'linux'
  const unsupported = { status: 1, output: expect.stringContaining('require Linux procfs') }

  it('reports accumulating listeners and sockets across three short isolated files', () => {
    const retained = {
      status: 1,
      output: expect.stringMatching(
        /type: TCPSocketWrap[\s\S]*PostgreSQL pool metrics:[\s\S]*type: TCPServerWrap/,
      ),
      junit: expect.stringContaining('tests="15" assertions="0" failures="2" skipped="0"'),
    }
    expect(runGuard(false)).toMatchObject(supported ? retained : unsupported)
  })

  it('does not report promptly closed endpoints on supported platforms', () => {
    const closed = {
      status: 0,
      junit: expect.stringContaining('tests="15" assertions="0" failures="0" skipped="0"'),
    }
    expect(runGuard(true)).toMatchObject(supported ? closed : unsupported)
  })
})
