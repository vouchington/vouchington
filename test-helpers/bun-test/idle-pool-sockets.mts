import type { PoolMetrics } from '@vouchington/vitest/diagnostics'

type Checkpoint = {
  tcpSocketHandles: ReadonlySet<object>
  poolMetrics: PoolMetrics | null
}

// A registered pool keeps idle connections for reuse, up to its own size limit, so their number
// follows how many queries ran in parallel and is not a leak. Leave out only sockets that are both
// matched to a registered pool and reported idle by it. A client that was never returned, a socket
// no registered pool owns, and every other resource type still count.
export function excludeIdlePoolSockets(
  counts: ReadonlyMap<string, number>,
  { tcpSocketHandles, poolMetrics }: Checkpoint,
  poolOwned: ReadonlySet<object> | undefined,
): Map<string, number> {
  const remaining = new Map(counts)
  if (!poolMetrics || !poolOwned) return remaining
  let idle = 0
  for (const pool of Object.values(poolMetrics)) idle += pool.idle
  let matched = 0
  for (const socket of tcpSocketHandles) if (poolOwned.has(socket)) matched++
  const sockets = counts.get('TCPSocketWrap') ?? 0
  remaining.set('TCPSocketWrap', sockets - Math.min(idle, matched))
  return remaining
}
