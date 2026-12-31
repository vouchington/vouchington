import { performance } from 'node:perf_hooks'
import type { PoolMetrics, PoolSocketHandles as Handles } from '@vouchington/vitest/diagnostics'

// Distinguish an established socket becoming pool-owned from a new connection.
// Apply the same comparison in reverse for departures and lost ownership.
function arrivals(before: Handles, after: Handles) {
  let registered = 0
  let other = 0
  let reclassified = 0
  for (const socket of after.active) {
    if (before.active.has(socket)) {
      if (after.owned.has(socket) && !before.owned.has(socket)) reclassified++
    } else if (after.owned.has(socket)) registered++
    else other++
  }
  return { registered, other, reclassified }
}

function describeChanges(before: Handles, after: Handles, elapsed: number) {
  const added = arrivals(before, after)
  const removed = arrivals(after, before)
  return `${Math.round(elapsed)}ms pg +${added.registered}/-${removed.registered} other +${added.other}/-${removed.other} reclassified +${added.reclassified}/-${removed.reclassified}`
}

function detectorCounts(tcpSockets: number, pools: PoolMetrics | null) {
  if (!pools) return `${tcpSockets}/unknown`
  let idle = 0
  let busy = 0
  let waiting = 0
  for (const pool of Object.values(pools)) {
    idle += pool.idle
    busy += pool.nonIdleOrConnecting
    waiting += pool.waiting
  }
  return `${tcpSockets}/${idle}/${busy}/${waiting}`
}

const windowSize = 8

// Count consecutive final samples, even when pool ownership arrives late.
// Classify each identity by its current owner. A missing sample breaks a streak.
function describeSurvivors(streaks: Map<object, number>, latest: Handles | null) {
  if (!latest) return 'unknown'
  const pg = Array<number>(windowSize).fill(0)
  const other = Array<number>(windowSize).fill(0)
  for (const [socket, length] of streaks) {
    const counts = latest.owned.has(socket) ? pg : other
    for (let i = 0; i < length; i++) counts[i]!++
  }
  return `pg ${pg.join(', ')} other ${other.join(', ')}`
}

// Retain identities only for the most recent final sample. The detector can
// use an earlier sample during a handshake.
export function trackBunSocketOwnership(read: () => Handles | null) {
  const recent: { counts: string; changes: string; detector: string }[] = []
  let previous: Handles | null = null
  let previousTime = 0
  let latest: Handles | null = null
  let streaks = new Map<object, number>()
  return {
    sample() {
      latest = read()
      return latest
    },
    // PostgreSQL sockets in the final sample. Read before checkpoint() clears it.
    owned() {
      return latest?.owned
    },
    checkpoint(tcpSockets: number, pools: PoolMetrics | null) {
      if (recent.length === windowSize) recent.shift()
      const next = new Map<object, number>()
      if (latest) {
        for (const socket of latest.active) {
          next.set(socket, Math.min(windowSize, (streaks.get(socket) ?? 0) + 1))
        }
      }
      streaks = next
      const now = performance.now()
      recent.push({
        detector: detectorCounts(tcpSockets, pools),
        counts: latest ? `${latest.owned.size}/${latest.active.size}` : 'unknown',
        changes: latest && previous ? describeChanges(previous, latest, now - previousTime) : 'n/a',
      })
      previous = latest
      previousTime = now
      latest = null
    },
    describe() {
      return [
        `Bun current sockets present in at least 1 through ${windowSize} consecutive final samples: ${describeSurvivors(streaks, previous)}`,
        `Bun last samples (registered PostgreSQL/active TCP, oldest first): ${recent.map(row => row.counts).join(' -> ')}`,
        `Bun detector checkpoints (TCP/PG idle/non-idle or connecting/waiting, oldest first): ${recent.map(row => row.detector).join(', ')}`,
        `Bun TCP changes since prior checkpoint (reclassified +into/-out of pg): ${recent.map(row => row.changes).join(' | ')}`,
      ].join('\n')
    },
  }
}
