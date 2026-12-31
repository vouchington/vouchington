// A registered pool keeps idle connections for reuse, up to its own size limit, so their number
// follows how many queries ran in parallel and is not a leak. Leave out only the sockets whose
// client the pool lists as idle. A client that was never returned, a socket no registered pool
// owns, and every other resource type still count.
export function excludeIdlePoolSockets(
  counts: ReadonlyMap<string, number>,
  idle: ReadonlySet<object> | undefined,
): Map<string, number> {
  const remaining = new Map(counts)
  if (idle) remaining.set('TCPSocketWrap', (counts.get('TCPSocketWrap') ?? 0) - idle.size)
  return remaining
}
