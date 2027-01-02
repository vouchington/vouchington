import { Server } from 'node:http'
import { logger } from '@ts-shared/utils/logger'

/**
 * Next's standalone server handles SIGTERM with `server.close()` and waits for every connection to
 * end. A request in flight at that moment leaves a kept-alive connection behind, which holds the
 * process for the whole keep-alive timeout. Next exposes no hook that receives its server, so wrap
 * `close` and leave the signal handling and cleanup to Next.
 */
export function drainConnectionsOnServerClose({
  sweepIntervalMs = 100,
  // ECS sends SIGKILL 30 s after SIGTERM. Next's own cleanup runs in the time that is left.
  deadlineMs = 20_000,
} = {}): void {
  const close = Server.prototype.close
  // oxlint-disable-next-line no-mistakes/no-object-mutation -- Next keeps its server private, so the prototype is the only place to reach it.
  Server.prototype.close = function drainingClose(this: Server, callback) {
    const result = close.call(this, callback)
    // oxlint-disable-next-line no-mistakes/restricted-api-usage -- Node and Bun emit no event when a connection becomes idle, and the sweep stops with the server or the deadline below.
    const sweep = setInterval(() => this.closeIdleConnections(), sweepIntervalMs).unref()
    // The close listener below cancels this, so it runs only while a connection is still open.
    const deadline = setTimeout(() => {
      logger.warn('Server shutdown deadline reached: closing connections that are still open')
      this.closeAllConnections()
    }, deadlineMs).unref()
    this.once('close', () => {
      clearInterval(sweep)
      clearTimeout(deadline)
    })
    return result
  }
}
