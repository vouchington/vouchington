import { EventEmitter, once } from 'node:events'
import { connect, createServer, type Socket } from 'node:net'
import { describe, expect, it } from 'vitest'
import { createForkLeakDetector } from '@vouchington/vitest/diagnostics'
import {
  idleBunPoolSockets,
  readBunPoolSocketHandles,
  registerBunPoolSockets,
} from '../backend/test-helpers/bun-pool-sockets.mts'
import { excludeIdlePoolSockets } from './bun-test/idle-pool-sockets.mts'

type Sample = { counted: number; idle: number }

function rawSockets({ counted, idle }: Sample) {
  return new Map([['TCPSocketWrap', counted + idle]])
}

function countedSockets(sample: Sample) {
  const idle = new Set(Array.from({ length: sample.idle }, () => ({})))
  return excludeIdlePoolSockets(rawSockets(sample), idle)
}

function reportedTypes(baseline: number, samples: Sample[], count = countedSockets) {
  const detector = createForkLeakDetector()
  // The detector takes its baseline from the first five checkpoints.
  const warmup = Array.from({ length: 5 }, () => ({ counted: baseline, idle: 0 }))
  return [...warmup, ...samples].flatMap(sample =>
    detector.record(count(sample), 'example.test.mts').map(verdict => verdict.type),
  )
}

describe('excludeIdlePoolSockets', () => {
  // Idle PostgreSQL clients and other sockets at the last eight checkpoints of two CI failures.
  it.each([
    { baseline: 9, counted: 9, idle: [2, 5, 8, 7, 10, 7, 6, 11] },
    { baseline: 8, counted: 10, idle: [3, 4, 7, 5, 7, 7, 7, 8] },
  ])(
    'accepts idle pool growth that the raw socket count reports ($counted other)',
    ({ baseline, counted, idle }) => {
      const samples = idle.map(count => ({ counted, idle: count }))
      expect(reportedTypes(baseline, samples, rawSockets)).toEqual(['TCPSocketWrap'])
      expect(reportedTypes(baseline, samples)).toEqual([])
    },
  )

  it('still reports growth in sockets that are not idle', () => {
    // The detector reports a steady leak of one socket per checkpoint at the eleventh.
    const samples = Array.from({ length: 11 }, (_, step) => ({ counted: 9 + step, idle: 3 }))
    expect(reportedTypes(9, samples)).toEqual(['TCPSocketWrap'])
  })

  it('counts every socket when the idle ones are unknown', () => {
    const counts = new Map([['TCPSocketWrap', 1]])
    expect(excludeIdlePoolSockets(counts, idleBunPoolSockets(new Set([{}])))).toEqual(counts)
  })
})

describe('idleBunPoolSockets', () => {
  it('names only sockets whose client was idle in that sample', async () => {
    const expected =
      process.platform === 'linux'
        ? { busyOnly: 0, returned: 1, removed: 0, returnedAfterClose: 1 }
        : { message: 'Bun fork leak checks require Linux procfs' }
    expect(await observeIdle().catch((err: unknown) => err)).toMatchObject(expected)
  })
})

async function observeIdle() {
  const idle: { client: object }[] = []
  const pool = Object.assign(new EventEmitter(), { _idle: idle })
  registerBunPoolSockets([pool])
  const server = createServer()
  let client: Socket | undefined
  let peer: Socket | undefined
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('TCP server has no address')
    const accepted = once(server, 'connection')
    client = connect(address.port, '127.0.0.1')
    await once(client, 'connect')
    peer = (await accepted)[0]
    const pooled = { connection: { stream: client } }
    pool.emit('connect', pooled)
    const read = () => readBunPoolSocketHandles().active
    const count = (sample: Set<object>) => idleBunPoolSockets(sample)?.size

    // An idle client with no TCP socket must not stand in for the one still checked out.
    idle.push({ client: {} })
    const busyOnly = count(read())
    idle.push({ client: pooled })
    const returnedSample = read()
    const returned = count(returnedSample)
    // A client the pool dropped still counts while its socket is open.
    idle.pop()
    const removed = count(read())
    client.destroy()
    read()
    return { busyOnly, returned, removed, returnedAfterClose: count(returnedSample) }
  } finally {
    client?.destroy()
    peer?.destroy()
    await new Promise<void>(resolve => {
      server.close(() => resolve())
    })
  }
}
