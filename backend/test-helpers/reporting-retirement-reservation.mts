import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createConnection, createServer, type Socket } from 'node:net'
import { write } from '@data-stores/psql'

/** A host-local reservation for tests that share the reporting parent and its single pending slot. */
export async function reserveReportingRetirementParent(): Promise<() => Promise<void>> {
  const {
    rows: [target],
  } = await write<{ id: string }>(
    `/* reserveReportingRetirementParent:database */
    SELECT concat_ws(':', inet_server_addr()::text, inet_server_port()::text, current_database()) AS id`,
  )
  // Same-host runs sharing a database rendezvous at the same loopback port.
  // The OS reclaims it on process exit, including after a crash.
  const hash = createHash('sha256').update(`reporting-retirement:${target!.id}`).digest()
  const endpoint = { host: '127.0.0.1', port: 49_152 + (hash.readUInt16BE() % 16_384) }
  const deadline = AbortSignal.timeout(4_000)
  for (;;) {
    deadline.throwIfAborted()
    const peers = new Set<Socket>()
    const server = createServer(peer => {
      peers.add(peer)
      peer.on('error', () => peer.destroy())
      peer.on('close', () => peers.delete(peer))
    })
    try {
      const listening = once(server, 'listening')
      server.listen(endpoint)
      await listening
    } catch (listenErr) {
      if (!hasCode(listenErr, 'EADDRINUSE')) throw listenErr
      const previous = createConnection(endpoint)
      try {
        await once(previous, 'close', { signal: deadline })
      } catch (err) {
        // The other process may have released the reservation before we connected.
        if (!hasCode(err, 'ECONNREFUSED')) throw err
      } finally {
        previous.destroy()
      }
      continue
    }
    return async () => {
      const closed = once(server, 'close')
      server.close()
      for (const peer of peers) peer.end()
      await closed
    }
  }
}

function hasCode(err: unknown, code: string): boolean {
  return err instanceof Error && 'code' in err && err.code === code
}
