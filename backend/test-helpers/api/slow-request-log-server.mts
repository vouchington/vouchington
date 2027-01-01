import { once } from 'node:events'
import {
  createServer,
  request as httpRequest,
  type ClientRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { sendHttpRequest } from './http-boundary.mts'

type Listener = (req: IncomingMessage, res: ServerResponse) => unknown

const servers: Array<ReturnType<typeof createServer>> = []

/** Serves `listener` and reports each closed response, after the record was written. */
export async function serve(listener: Listener) {
  let closedCount = 0
  const waiters: Array<{ count: number; resolve: () => void }> = []
  const server = createServer((req, res) => {
    void listener(req, res)
    res.once('close', () => {
      closedCount += 1
      for (const waiter of waiters) if (closedCount >= waiter.count) waiter.resolve()
    })
  })
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return {
    server,
    port,
    closed: (count: number) =>
      new Promise<void>(resolve => {
        if (closedCount >= count) resolve()
        else waiters.push({ count, resolve })
      }),
  }
}

export function send(port: number, path: string): ClientRequest {
  const request = httpRequest({ host: '127.0.0.1', port, path })
  request.on('error', () => {})
  request.end()
  return request
}

export async function get(server: ReturnType<typeof createServer>, path: string): Promise<string> {
  const response = await sendHttpRequest(server, { method: 'GET', path })
  return response.body
}

export function closeServers(): void {
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
}
