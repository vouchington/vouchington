import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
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

// Compare the last sample of each test, retaining identities for just one
// interval. The detector can use an earlier sample during a handshake.
export function trackBunSocketOwnership(read: () => Handles | null) {
  const recent: { counts: string; changes: string; detector: string }[] = []
  let previous: Handles | null = null
  let previousTime = 0
  let latest: Handles | null = null
  return {
    sample() {
      latest = read()
      return latest
    },
    checkpoint(tcpSockets: number, pools: PoolMetrics | null) {
      if (recent.length === 8) recent.shift()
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
    async followUp(readPools: () => PoolMetrics | null) {
      // Only after a TCP verdict. Give the test pools' 100 ms idle timers a
      // chance to run without introducing another detector checkpoint.
      try {
        await delay(200)
        const current = read()
        if (!current || !previous) return 'Bun TCP follow-up unavailable'
        const changes = describeChanges(previous, current, performance.now() - previousTime)
        const counts = detectorCounts(current.active.size, readPools())
        return `Bun TCP follow-up since last sample: ${changes}; TCP/PG idle/non-idle or connecting/waiting: ${counts}`
      } catch {
        // A secondary diagnostic must never replace the original failure.
        return 'Bun TCP follow-up unavailable'
      }
    },
    describe() {
      return [
        `Bun last samples (registered PostgreSQL/active TCP, oldest first): ${recent.map(row => row.counts).join(' -> ')}`,
        `Bun detector checkpoints (TCP/PG idle/non-idle or connecting/waiting, oldest first): ${recent.map(row => row.detector).join(', ')}`,
        `Bun TCP changes since prior checkpoint (reclassified +into/-out of pg): ${recent.map(row => row.changes).join(' | ')}`,
      ].join('\n')
    },
  }
}
