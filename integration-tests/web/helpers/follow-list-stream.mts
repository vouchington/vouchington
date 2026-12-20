import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { connect, createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { createTraceProxy } from 'vouchington-tooling/integration-test-helpers'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { PLAYWRIGHT_CHROME_UA } from './constants.mts'
import type { WebIntegrationClient } from './client.mts'

const requestTimeoutMs = 3500

export async function createGatedTraceProxy(backendOrigin: string) {
  const proxy = await createTraceProxy(0, backendOrigin)
  const originalFetch = globalThis.fetch
  // The trace proxy runs here, while the HTML reader runs in a Vitest fork.
  // Only the fixture's collection GET waits for the reader to close its socket.
  const username = `stream${randomBytes(5).toString('hex')}`
  const gate = resolve(tmpdir(), `${username}.sock`)
  process.env.WEB_INTEGRATION_STREAM_USER = username
  process.env.WEB_INTEGRATION_STREAM_GATE = gate
  const collection = `${backendOrigin}/api/v1/users/${username}/users/followers`
  globalThis.fetch = async (input, init) => {
    if (
      init?.method === 'GET' &&
      input instanceof URL &&
      input.origin + input.pathname === collection
    ) {
      const socket = connect(gate)
      try {
        await once(socket, 'end', { signal: AbortSignal.timeout(requestTimeoutMs + 500) })
      } finally {
        socket.destroy()
      }
    }
    return originalFetch(input, init)
  }

  return {
    origin: proxy.origin,
    close() {
      globalThis.fetch = originalFetch
      return proxy.close()
    },
  }
}

export async function readFollowersStream(client: WebIntegrationClient) {
  const username = process.env.WEB_INTEGRATION_STREAM_USER
  const gate = process.env.WEB_INTEGRATION_STREAM_GATE
  if (!username || !gate) throw new Error('Missing follow list stream fixture')
  await createTestUser({ username })
  const signal = AbortSignal.timeout(requestTimeoutMs)
  let pending: Socket | undefined
  const server = createServer(socket => {
    pending = socket
  })
  try {
    server.listen(gate)
    await once(server, 'listening', { signal })
    const [, response] = await Promise.all([
      once(server, 'connection', { signal }),
      client.request(`/user/${username}/users/followers`, {
        userAgent: PLAYWRIGHT_CHROME_UA,
        // Compression can buffer the end of the shell until the next chunk.
        headers: { 'accept-encoding': 'identity' },
        timeoutMs: requestTimeoutMs,
      }),
    ])
    if (!response.body) throw new Error('Expected a streaming response')
    let shell = ''
    let remainder = ''
    let released = false
    await response.body.pipeThrough(new TextDecoderStream()).pipeTo(
      new WritableStream<string>({
        write(chunk) {
          if (released) {
            remainder += chunk
            return
          }
          shell += chunk
          if (/<h1[^>]*>Followers<\/h1>/.test(shell)) {
            released = true
            pending?.end()
          }
        },
      }),
      { signal },
    )
    return { status: response.status, shell, remainder }
  } finally {
    pending?.destroy()
    server.close()
  }
}
