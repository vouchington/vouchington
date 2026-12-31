import { describe, expect, it } from 'vitest'
import { createForkLeakDetector } from '@vouchington/vitest/diagnostics'
import { excludeIdlePoolSockets } from './bun-test/idle-pool-sockets.mts'

type Sample = { other: number; idle: number; busy?: number; unmatchedIdle?: number }

function sockets(count: number) {
  return Array.from({ length: count }, () => ({}))
}

// `unmatchedIdle` clients are reported idle by a pool but not matched to an open socket.
function countedSockets({ other, idle, busy = 0, unmatchedIdle = 0 }: Sample) {
  const owned = sockets(idle + busy)
  const open = [...sockets(other), ...owned]
  return excludeIdlePoolSockets(
    new Map([
      ['TCPSocketWrap', open.length],
      ['TCPServerWrap', 1],
    ]),
    {
      tcpSocketHandles: new Set(open),
      poolMetrics: {
        write: {
          total: idle + unmatchedIdle + busy,
          idle: idle + unmatchedIdle,
          nonIdleOrConnecting: busy,
          waiting: 0,
        },
      },
    },
    new Set(owned),
  )
}

function reportedTypes(baseline: number, samples: Sample[], count = countedSockets) {
  const detector = createForkLeakDetector()
  // The detector takes its baseline from the first five checkpoints.
  const warmup = Array.from({ length: 5 }, () => ({ other: baseline, idle: 0 }))
  return [...warmup, ...samples].flatMap(sample =>
    detector.record(count(sample), 'example.test.mts').map(verdict => verdict.type),
  )
}

describe('excludeIdlePoolSockets', () => {
  // Idle PostgreSQL clients and other sockets at the last eight checkpoints of two CI failures.
  it.each([
    { baseline: 9, other: 9, idle: [2, 5, 8, 7, 10, 7, 6, 11] },
    { baseline: 8, other: 10, idle: [3, 4, 7, 5, 7, 7, 7, 8] },
  ])(
    'accepts idle pool growth that the raw socket count reports ($other other)',
    ({ baseline, other, idle }) => {
      const samples = idle.map(count => ({ other, idle: count }))
      const raw = (sample: Sample) => new Map([['TCPSocketWrap', sample.other + sample.idle]])
      expect(reportedTypes(baseline, samples, raw)).toEqual(['TCPSocketWrap'])
      expect(reportedTypes(baseline, samples)).toEqual([])
    },
  )

  it.each([
    ['clients that are never returned', (step: number) => ({ other: 9, idle: 3, busy: step })],
    ['sockets no pool owns', (step: number) => ({ other: 9 + step, idle: 3 })],
    [
      'unowned sockets hidden behind unmatched idle clients',
      (step: number) => ({ other: 9 + step, idle: 0, unmatchedIdle: step }),
    ],
  ])('still reports growth in %s', (_name, sample) => {
    // The detector reports a steady leak of one socket per checkpoint at the eleventh.
    const samples = Array.from({ length: 11 }, (_, step) => sample(step))
    expect(reportedTypes(9, samples)).toEqual(['TCPSocketWrap'])
  })

  it('counts every socket when pool state or ownership is unknown', () => {
    const socket = {}
    const counts = new Map([['TCPSocketWrap', 1]])
    const idle = { write: { total: 1, idle: 1, nonIdleOrConnecting: 0, waiting: 0 } }
    const tcpSocketHandles = new Set([socket])
    expect(
      excludeIdlePoolSockets(counts, { tcpSocketHandles, poolMetrics: null }, new Set([socket])),
    ).toEqual(counts)
    expect(
      excludeIdlePoolSockets(counts, { tcpSocketHandles, poolMetrics: idle }, undefined),
    ).toEqual(counts)
  })
})
