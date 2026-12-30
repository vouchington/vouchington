import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { EventEmitter, once } from 'node:events'
import { connect, createServer, type Socket } from 'node:net'
import {
  waitForForkLeakHandshakeSettle,
  waitForResourceCloseCallbacks,
} from '@vouchington/vitest/diagnostics'
import { createBunForkLeakDetector } from './bun-test/fork-leak-history.mts'
import { readBunForkResources, trackBunSocketOwnership } from './bun-test/fork-leak.mts'
import {
  registerBunPoolSockets,
  readBunPoolSocketHandles,
} from '../backend/test-helpers/bun-pool-sockets.mts'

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

  it('rolls back a partial append before the same detector records another checkpoint', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bun-fork-history-'))
    vi.stubEnv('BUN_TEST_FORK_LEAK_DIR', directory)
    try {
      const file = join(directory, `${process.pid}.jsonl`)
      const counts = new Map([['TCPSocketWrap', 1]])
      const failure = new Error('disk full')
      let writes = 0
      const detector = createBunForkLeakDetector((path, row) => {
        if (++writes === 2) {
          appendFileSync(path, row.subarray(0, 5))
          throw failure
        }
        appendFileSync(path, row)
      })
      detector.record(counts, 'café')
      const first = readFileSync(file)
      expect(() => detector.record(counts, 'partial')).toThrow(failure)
      expect(readFileSync(file)).toEqual(first)
      detector.record(counts, 'recovered')
      expect(readFileSync(file, 'utf8')).toBe(
        `${first.toString('utf8')}["recovered",[["TCPSocketWrap",1]]]\n`,
      )
    } finally {
      vi.unstubAllEnvs()
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('repairs only an unfinished last write and rejects malformed completed records', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bun-fork-history-'))
    vi.stubEnv('BUN_TEST_FORK_LEAK_DIR', directory)
    try {
      const file = join(directory, `${process.pid}.jsonl`)
      const counts = new Map([['TCPSocketWrap', 1]])
      createBunForkLeakDetector().record(counts, 'café')
      const first = readFileSync(file, 'utf8')
      expect(() => createBunForkLeakDetector().record(counts, 'x'.repeat(4 * 1024 * 1024))).toThrow(
        'exceeds 4 MiB',
      )
      appendFileSync(file, '["partial",[[')
      createBunForkLeakDetector().record(counts, 'second')
      expect(readFileSync(file, 'utf8')).toBe(`${first}["second",[["TCPSocketWrap",1]]]\n`)
      appendFileSync(file, '["corrupt",[[\n')
      expect(() => createBunForkLeakDetector()).toThrow(SyntaxError)
    } finally {
      vi.unstubAllEnvs()
      rmSync(directory, { recursive: true, force: true })
    }
  })

  const supported = process.platform === 'linux'
  const unsupported = { status: 1, output: expect.stringContaining('require Linux procfs') }

  it('reports accumulating listeners and sockets across three short isolated files', () => {
    const retained = {
      status: 1,
      output: expect.stringMatching(
        /type: TCPSocketWrap[\s\S]*PostgreSQL pool metrics:[\s\S]*type: TCPServerWrap[\s\S]*Bun last samples/,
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

describe('Bun pool socket attribution', () => {
  it('keeps only the last sample per test and expires old counts', () => {
    const client = {}
    const handles = { active: new Set([client, {}]), owned: new Set([client]) }
    const read = vi.fn<() => typeof handles | null>().mockReturnValue(handles)
    const history = trackBunSocketOwnership(read)
    history.sample()
    history.checkpoint()
    for (let index = 0; index < 7; index++) {
      read.mockReturnValueOnce(null)
      history.sample()
      expect(history.sample()).toBe(handles)
      history.checkpoint()
    }
    read.mockReturnValueOnce(null)
    history.sample()
    history.checkpoint()
    expect(history.describe()).toContain(`${'1/2 -> '.repeat(7)}unknown`)
    expect(history.describe().split(' -> ')).toHaveLength(8)
    expect(history.describe().split(' | ')).toHaveLength(8)
    expect(read).toHaveBeenCalledTimes(16)
  })

  it('distinguishes replacement at equal counts from late pool ownership and resets on gaps', () => {
    const [pool, other] = [{}, {}] as const
    const [newPool, replacement] = [{}, {}] as const
    const snapshots = [
      { active: new Set([pool, other]), owned: new Set([pool]) },
      { active: new Set([newPool, replacement]), owned: new Set([newPool]) },
      { active: new Set([newPool, replacement]), owned: new Set([replacement]) },
      null,
      { active: new Set([pool, other]), owned: new Set([pool]) },
    ]
    const history = trackBunSocketOwnership(() => snapshots.shift() ?? null)
    while (snapshots.length) {
      history.sample()
      history.checkpoint()
    }
    const report = history.describe()
    expect(report).toContain('1/2 -> 1/2 -> 1/2 -> unknown -> 1/2')
    expect(report).toMatch(/\d+ms pg \+1\/-1 other \+1\/-1 reclassified \+0\/-0/)
    expect(report).toContain('pg +0/-0 other +0/-0 reclassified +1/-1 | n/a | n/a')
  })

  it.each([false, true])('coalesces only registered socket growth (mixed: %s)', async mixed => {
    const expected =
      process.platform === 'linux'
        ? { growth: 2, coalesced: !mixed, rawGrowth: 2, remaining: 0, retainedIdentities: 2 }
        : { message: 'Bun fork leak checks require Linux procfs' }
    expect(await samplePoolRamp(mixed).catch((err: unknown) => err)).toMatchObject(expected)
  })
})

async function samplePoolRamp(mixed: boolean) {
  const pool = new EventEmitter()
  registerBunPoolSockets([pool])
  const server = createServer()
  const sockets: Socket[] = []
  let result
  let beforeRegistration = new Set<object>()
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('TCP server has no address')
    result = await waitForForkLeakHandshakeSettle({
      readResources: readBunForkResources,
      readPoolSocketHandles: readBunPoolSocketHandles,
      readPoolMetrics: () => ({
        write: {
          total: 2,
          idle: sockets.length,
          nonIdleOrConnecting: 2 - sockets.length,
          waiting: 0,
        },
      }),
      async waitForTurn() {
        if (!sockets.length) {
          const accepted = once(server, 'connection')
          const client = connect(address.port, '127.0.0.1')
          sockets.push(client)
          await once(client, 'connect')
          const [peer] = await accepted
          sockets.push(peer)
          beforeRegistration = readBunPoolSocketHandles().active
          pool.emit('connect', { connection: { stream: client } })
          if (!mixed) pool.emit('connect', { connection: { stream: peer } })
        }
        await waitForResourceCloseCallbacks()
      },
    })
  } finally {
    for (const socket of sockets) socket.destroy()
    await new Promise<void>(resolve => {
      server.close(() => resolve())
    })
  }
  const initial = result.observations[0]!
  const opened = beforeRegistration.difference(initial.tcpSocketHandles)
  return {
    growth: result.snapshot.tcpSockets - initial.tcpSockets,
    coalesced: result.coalesced,
    rawGrowth: result.detectorSnapshot.tcpSockets - initial.tcpSockets,
    retainedIdentities: opened.intersection(result.snapshot.tcpSocketHandles).size,
    remaining: readBunPoolSocketHandles().owned.size,
  }
}
