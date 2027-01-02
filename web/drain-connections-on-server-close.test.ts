// @vitest-environment node
import { logger } from '@ts-shared/utils/logger'
import { once } from 'node:events'
import { createServer, Server, type ServerResponse } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { drainConnectionsOnServerClose } from './drain-connections-on-server-close'

const originalClose = Server.prototype.close
const servers: Server[] = []

async function listen(onRequest: (res: ServerResponse) => void) {
  const server = createServer((_req, res) => onRequest(res))
  // Far past the test timeout: only draining can close a kept-alive connection in time.
  server.keepAliveTimeout = 60_000
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}

function open(server: Server, request: string) {
  const socket = connect((server.address() as AddressInfo).port, '127.0.0.1')
  let received = ''
  socket.setEncoding('utf8')
  socket.on('data', chunk => (received += String(chunk)))
  socket.on('error', () => {})
  socket.write(request)
  return { closed: once(socket, 'close'), received: () => received }
}

function close(server: Server) {
  return new Promise<void>((resolve, reject) => {
    server.close(error => (error ? reject(error) : resolve()))
  })
}

const request = 'GET / HTTP/1.1\r\nHost: localhost\r\n\r\n'

describe('drainConnectionsOnServerClose', () => {
  afterEach(() => {
    Server.prototype.close = originalClose
    vi.restoreAllMocks()
    vi.useRealTimers()
    for (const server of servers.splice(0)) server.closeAllConnections()
  })

  it('completes a streamed response in flight, then closes its kept-alive connection', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    drainConnectionsOnServerClose({ sweepIntervalMs: 10 })
    const started = Promise.withResolvers<ServerResponse>()
    const server = await listen(res => {
      res.write('first')
      started.resolve(res)
    })
    const client = open(server, request)
    const response = await started.promise
    const swept = Promise.withResolvers<void>()
    let sweeps = 0
    vi.spyOn(server, 'closeIdleConnections').mockImplementation(() => {
      Server.prototype.closeIdleConnections.call(server)
      if (++sweeps === 3) swept.resolve()
    })

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const closed = close(server)
    // An active response must survive the sweeps.
    await swept.promise
    response.end('last')

    await closed
    await client.closed
    expect(client.received()).toContain('first')
    expect(client.received()).toContain('last')
    expect(client.received()).toContain('\r\n0\r\n\r\n')
    // Run past the deadline: the closed server must have cancelled it.
    vi.runAllTimers()
    expect(warn).not.toHaveBeenCalled()
  })

  it('cuts a response that never finishes at the deadline and logs one warning', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    drainConnectionsOnServerClose({ sweepIntervalMs: 10, deadlineMs: 100 })
    const started = Promise.withResolvers<void>()
    const server = await listen(res => {
      res.write('first')
      started.resolve()
    })
    const client = open(server, request)
    await started.promise

    await close(server)
    await client.closed
    expect(client.received()).not.toContain('\r\n0\r\n\r\n')
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Server shutdown deadline reached: closing connections that are still open',
    )
  })
})
