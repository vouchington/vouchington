// A registered PostgreSQL pool and an AWS Emulator client keep idle connections for reuse, so their
// number follows how many queries ran in parallel and how many clients were used, and is not a
// leak. Leave out only the sockets their owner lists as idle. A client that was never returned, a
// response that was never read, any other socket, and every other resource type still count.
export function excludeIdlePoolSockets(
  counts: ReadonlyMap<string, number>,
  idle: ReadonlySet<object> | undefined,
): Map<string, number> {
  const remaining = new Map(counts)
  if (idle) remaining.set('TCPSocketWrap', (counts.get('TCPSocketWrap') ?? 0) - idle.size)
  return remaining
}
