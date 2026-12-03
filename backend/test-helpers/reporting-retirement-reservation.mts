import { once } from 'node:events'
import { createConnection, createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A host-local reservation for tests that share the reporting parent and its single pending slot. */
export async function reserveReportingRetirementParent(): Promise<() => Promise<void>> {
  const name = `voucha-reporting-retirement-${process.getuid?.() ?? 'test'}`
  // Linux releases abstract sockets even if the test process is terminated.
  const path = process.platform === 'linux' ? `\0${name}` : join(tmpdir(), `${name}.sock`)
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
      server.listen(path)
      await listening
    } catch (listenErr) {
      if (!hasCode(listenErr, 'EADDRINUSE')) throw listenErr
      const previous = createConnection(path)
      try {
        await once(previous, 'close', { signal: deadline })
      } catch (err) {
        // The other process may have released the reservation before we connected.
        if (
          !hasCode(err, 'ENOENT') &&
          !(process.platform === 'linux' && hasCode(err, 'ECONNREFUSED'))
        )
          throw err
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
